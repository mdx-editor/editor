import { nestedMarkdownEditors } from './utils/nestedMarkdownEditors'
import { getImportPoint } from './utils/getImportPoint'
import type { LexicalNode } from 'lexical'
import * as Mdast from 'mdast'
import { fromMarkdown, type Extension as FromMarkdownExtension } from 'mdast-util-from-markdown'
import { ParseOptions } from 'micromark-util-types'
import { FORMAT } from './FormatConstants'
import { CodeBlockEditorDescriptor } from './plugins/codeblock'
import { DirectiveDescriptor } from './plugins/directives'
import { JsxComponentDescriptor } from './plugins/jsx'
import { type JsxKindMismatchPolicy, reconcileJsxKindMismatches } from './plugins/jsx/reconcileJsxKind'
import { isHtmlTagName } from './plugins/jsx/jsxTagName'
import { type ComponentImport, getImportSpecifiers, withComponentImport } from './plugins/jsx/imports'

export interface ImportStatement {
  source: string
  defaultExport: boolean
}

/**
 * Metadata that is provided to the visitors
 */
interface MetaData {
  importDeclarations: Record<string, ImportStatement>
}

/**
 * Per-plugin import context passed to {@link MdastImportVisitor} functions.
 */
export interface Descriptors {
  jsxComponentDescriptors: JsxComponentDescriptor[]
  /** How parsed JSX node kinds are reconciled with their component descriptors. */
  jsxKindMismatchPolicy?: JsxKindMismatchPolicy
  directiveDescriptors: DirectiveDescriptor[]
  codeBlockEditorDescriptors: CodeBlockEditorDescriptor[]
  /**
   * The fallback language used to select a code block editor when a fenced code block's own language has no matching descriptor.
   */
  defaultCodeBlockLanguage?: string
}

export type { Options as FromMarkdownOptions } from 'mdast-util-from-markdown'

export type MdastExtension = FromMarkdownExtension | FromMarkdownExtension[]

export type MdastExtensions = MdastExtension[]

/**
 * Implement this interface to convert certain mdast nodes into lexical nodes.
 * @typeParam UN - The type of the mdast node that is being visited.
 * @group Markdown Processing
 */
export interface MdastImportVisitor<UN extends Mdast.Nodes> {
  /**
   * The test function that determines if this visitor should be used for the given node.
   * As a convenience, you can also pass a string here, which will be compared to the node's type.
   * @param descriptors - the registered descriptors and fallback values for composite nodes.
   */
  testNode: ((mdastNode: Mdast.Nodes, descriptors: Descriptors) => boolean) | string
  visitNode(params: {
    /**
     * The node that is currently being visited.
     */
    mdastNode: UN
    /**
     * The MDAST parent of the node that is currently being visited.
     */
    mdastParent: Mdast.Parent | null
    /** Available during child traversal so visitors need not search the parent for each node. */
    previousMdastSibling?: Mdast.Nodes
    /**
     * Top-level insertMarkdown visitors receive an insertion point. Check for 'getKey' before using Lexical node methods.
     */
    lexicalParent: LexicalNode | ImportPoint
    /**
     * The descriptors for composite nodes (jsx, directives, code blocks).
     */
    descriptors: Descriptors
    /**
     * metaData: context data provided from the import visitor.
     */
    metaData: MetaData
    /**
     * A set of convenience utilities that can be used to add nodes to the lexical tree.
     */
    actions: {
      /**
       * Iterate the children of the node with the lexical node as the parent.
       */
      visitChildren(node: Mdast.Parent, lexicalParent: LexicalNode | ImportPoint): void

      /**
       * Add the given node to the lexical tree, and iterate the current mdast node's children with the newly created lexical node as a parent.
       */
      addAndStepInto(lexicalNode: LexicalNode): void

      /**
       * Adds formatting as a context for the current node and its children.
       * This is necessary due to mdast treating formatting as a node, while lexical considering it an attribute of a node.
       */
      addFormatting(format: FORMAT, node?: Mdast.Parent | null): void

      /**
       * Removes formatting as a context for the current node and its children.
       * This is necessary due to mdast treating formatting as a node, while lexical considering it an attribute of a node.
       */
      removeFormatting(format: FORMAT, node?: Mdast.Parent | null): void
      /**
       * Access the current formatting context.
       */
      getParentFormatting(): number
      /**
       * Adds styling as a context for the current node and its children.
       * This is necessary due to mdast treating styling as a node, while lexical considering it an attribute of a node.
       */
      addStyle(style: string, node?: Mdast.Parent | null): void
      /**
       * Access the current style context.
       */
      getParentStyle(): string
      /**
       * Go to next visitor in the visitors chain for potential processing from a different visitor with a lower priority
       */
      nextVisitor(): void
    }
  }): void
  /**
   * Default 0, optional, sets the priority of the visitor. The higher the number, the earlier it will be called.
   */
  priority?: number
  /** @internal Marks the visitor that owns descriptor-based JSX kind reconciliation. */
  jsxKindReconciliationOwner?: boolean
  /** @internal Only traverse children that the visitor passes to this or a nested editor. */
  importChildren?: 'direct' | 'nested'
}

function isParent(node: unknown): node is Mdast.Parent {
  return typeof node === 'object' && node !== null && 'children' in node && Array.isArray(node.children)
}

type Reference = Mdast.LinkReference | Mdast.ImageReference

function inlineReference(node: Reference, definition: Mdast.Definition): Mdast.Link | Mdast.Image {
  // A shortcut like [^1] may be a footnote in a Markdown dialect without a registered parser.
  if (node.type === 'linkReference' && node.referenceType === 'shortcut' && node.identifier.startsWith('^')) {
    throw new UnrecognizedMarkdownConstructError(`Unsupported footnote: ${node.identifier}`)
  }
  const props = { url: definition.url, title: definition.title ?? null, position: node.position }
  return node.type === 'linkReference'
    ? { type: 'link', ...props, children: node.children }
    : { type: 'image', ...props, alt: node.alt ?? null }
}

function resolveReferenceDefinitions(root: Mdast.Root, hasVisitor: (node: Mdast.Nodes) => boolean) {
  const definitions = new Map<string, Mdast.Definition>()
  const references: Reference[] = []
  const collect = (node: Mdast.Nodes) => {
    if (node.type === 'definition') {
      if (!definitions.has(node.identifier)) definitions.set(node.identifier, node)
      else if (!hasVisitor(node)) throw new UnrecognizedMarkdownConstructError(`Duplicate definition: ${node.identifier}`)
    } else if (node.type === 'linkReference' || node.type === 'imageReference') {
      references.push(node)
    }
    if (isParent(node)) node.children.forEach(collect)
  }
  collect(root)
  const used = new Set<Mdast.Definition>()
  const delegated = new Set<Mdast.Definition>()
  const replacements = new Map<Reference, Mdast.Link | Mdast.Image>()
  for (const reference of references) {
    const def = definitions.get(reference.identifier)
    if (!def) continue
    if (hasVisitor(reference)) {
      delegated.add(def)
      continue
    }
    const replacement = inlineReference(reference, def)
    // Nested editors import their children after the parent has already emitted onChange.
    if (!hasVisitor(replacement)) throw new UnrecognizedMarkdownConstructError(`Missing visitor for ${replacement.type}`)
    replacements.set(reference, replacement)
    used.add(def)
  }

  for (const def of definitions.values()) {
    if (!used.has(def) && !delegated.has(def) && !hasVisitor(def)) {
      throw new UnrecognizedMarkdownConstructError(`Unused definition: ${def.identifier}`)
    }
  }

  function rewrite(node: Mdast.Parent, remaining?: (node: Mdast.Nodes) => boolean) {
    const children: Mdast.RootContent[] = []
    for (const child of node.children) {
      if (child.type === 'definition' && used.has(child) && !(remaining ?? hasVisitor)(child)) continue
      let next = child
      if (child.type === 'linkReference' || child.type === 'imageReference') {
        next = replacements.get(child) ?? child
        const def = definitions.get(child.identifier)
        if (remaining && def && !remaining(child)) {
          next = inlineReference(child, def)
          if (!remaining(next)) throw new UnrecognizedMarkdownConstructError(`Missing visitor for ${next.type}`)
          used.add(def)
        }
      }
      if (isParent(next)) rewrite(next, remaining)
      children.push(next)
    }
    node.children = children
  }
  if (replacements.size) rewrite(root)
  return { definitions, used, rewriteNested: delegated.size ? rewrite : undefined }
}

const TEXT_BLOCK_TYPES = new Set(['paragraph', 'heading', 'tableCell'])

export interface ImportPoint {
  append(node: LexicalNode): void
  getType(): string
}

/**
 * The options of the tree import utility. Not meant to be used directly.
 */
export interface MdastTreeImportOptions extends Descriptors {
  root: ImportPoint
  visitors: MdastImportVisitor<Mdast.Nodes>[]
  mdastRoot: Mdast.Root
}

/** @internal */
export interface MarkdownParseOptions extends Omit<MdastTreeImportOptions, 'mdastRoot'> {
  markdown: string
  syntaxExtensions: NonNullable<ParseOptions['extensions']>
  mdastExtensions: MdastExtensions
}

/**
 * An extension for the `fromMarkdown` utility markdown parse.
 * @internal
 */
export type SyntaxExtension = MarkdownParseOptions['syntaxExtensions'][number]

/**
 * An error that gets thrown when the Markdown parsing fails due to a syntax error.
 * @group Markdown Processing
 */
export class MarkdownParseError extends Error {
  constructor(message: string, cause: unknown) {
    super(message)
    this.name = 'MarkdownParseError'
    this.cause = cause
  }
}

/**
 * An error that gets thrown when the Markdown parsing encounters a node that has no corresponding {@link MdastImportVisitor}.
 * @group Markdown Processing
 */
export class UnrecognizedMarkdownConstructError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnrecognizedMarkdownConstructError'
  }
}

function unsupportedNode(node: Mdast.Nodes) {
  const name = 'name' in node ? node.name : 'N/A'
  return new UnrecognizedMarkdownConstructError(
    `Parsing of the following markdown structure failed: ${JSON.stringify({ type: node.type, name })}`
  )
}

function isNestedEditorParent(node: Mdast.Nodes) {
  return (
    node.type === 'containerDirective' ||
    node.type === 'textDirective' ||
    node.type === 'leafDirective' ||
    node.type === 'table' ||
    ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && (node.name === null || !isHtmlTagName(node.name)))
  )
}

function gatherMetadata(mdastNode: Mdast.RootContent | Mdast.Root): MetaData {
  const importsMap = new Map<string, ComponentImport>()
  if (mdastNode.type !== 'root') {
    return {
      importDeclarations: {}
    }
  }
  for (const node of mdastNode.children) {
    if (node.type === 'mdxjsEsm') {
      for (const specifier of getImportSpecifiers(node)) {
        importsMap.set(specifier.localName, specifier)
      }
    }
  }
  function carryImports(node: Mdast.Nodes, inherited = false) {
    if ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && node.name) {
      const declaration = importsMap.get(node.name.split('.')[0])
      if (declaration) {
        const importSpecifier: ComponentImport = { ...declaration, inherited }
        node.data = withComponentImport(node, importSpecifier).data
      }
    }
    if ('children' in node) {
      const nested = inherited || isNestedEditorParent(node)
      node.children.forEach((child) => {
        carryImports(child, nested)
      })
    }
  }
  carryImports(mdastNode)
  return {
    importDeclarations: Object.fromEntries(importsMap.entries())
  }
}

/** @internal */
export function importMarkdownToLexical({
  root,
  markdown,
  visitors,
  syntaxExtensions,
  mdastExtensions,
  ...descriptors
}: MarkdownParseOptions): void {
  let mdastRoot: Mdast.Root
  try {
    mdastRoot = fromMarkdown(markdown, {
      extensions: syntaxExtensions,
      mdastExtensions
    })
  } catch (e: unknown) {
    if (e instanceof Error) {
      throw new MarkdownParseError(`Error parsing markdown: ${e.message}`, e)
    } else {
      throw new MarkdownParseError(`Error parsing markdown: ${e}`, e)
    }
  }

  const references = resolveReferenceDefinitions(mdastRoot, (node) =>
    visitors.some((visitor) =>
      typeof visitor.testNode === 'string' ? visitor.testNode === node.type : visitor.testNode(node, descriptors)
    )
  )

  if (mdastRoot.children.length === 0) {
    mdastRoot.children.push({ type: 'paragraph', children: [] })
  }

  // leave empty paragraph, so that the user can start typing
  if (mdastRoot.children.at(-1)?.type !== 'paragraph') {
    mdastRoot.children.push({ type: 'paragraph', children: [] })
  }

  importTree({ root, mdastRoot, visitors, ...descriptors }, references)
}

export function importMdastTreeToLexical(options: MdastTreeImportOptions): void {
  importTree(options)
}

function importTree(
  { root, mdastRoot, visitors, ...descriptors }: MdastTreeImportOptions,
  references?: ReturnType<typeof resolveReferenceDefinitions>
): void {
  const deferredDefinitions: Mdast.Definition[] = []
  visitors = [...visitors].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))

  function findVisitor(mdastNode: Mdast.Nodes, skipVisitors: Set<number> | null = null) {
    return visitors.find((visitor, index) => {
      if (skipVisitors?.has(index)) {
        return false
      }
      if (typeof visitor.testNode === 'string') {
        return visitor.testNode === mdastNode.type
      }
      return visitor.testNode(mdastNode, descriptors)
    })
  }

  mdastRoot = reconcileJsxKindMismatches(
    mdastRoot,
    descriptors.jsxComponentDescriptors,
    descriptors.jsxKindMismatchPolicy ?? 'source',
    (node) => findVisitor(node)?.jsxKindReconciliationOwner === true
  )

  const formattingMap = new WeakMap<Mdast.Parent, number>()
  const styleMap = new WeakMap<Mdast.Parent, string>()
  const metaData: MetaData = gatherMetadata(mdastRoot)

  function visitChildren(mdastNode: Mdast.Parent, lexicalParent: LexicalNode | ImportPoint) {
    if (!isParent(mdastNode)) {
      throw new Error('Attempting to visit children of a non-parent')
    }
    mdastNode.children.forEach((child, index) => {
      // Links, HTML elements and other inline parents do not set formatting themselves, so without this their text would
      // lose the formatting around them. Text blocks start fresh, which keeps a block-level <u> out of the text below it.
      if (isParent(child) && !TEXT_BLOCK_TYPES.has(child.type)) {
        const formatting = formattingMap.get(mdastNode)
        if (formatting !== undefined && !formattingMap.has(child)) {
          formattingMap.set(child, formatting)
        }
        const style = styleMap.get(mdastNode)
        if (style !== undefined && !styleMap.has(child)) {
          styleMap.set(child, style)
        }
      }
      visit(child, lexicalParent, mdastNode, mdastNode.children[index - 1])
    })
  }

  // Check deferred imports before the parent can export normalized Markdown or mount a broken editor.
  function checkChildren(node: Mdast.Parents, nested = false) {
    if (node.type === 'table') {
      for (const row of node.children) for (const cell of row.children) checkImport({ type: 'paragraph', children: cell.children })
      return
    }
    if (nested && (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement')) {
      const components = descriptors.jsxComponentDescriptors
      const descriptor = components.find((d) => d.name === node.name) ?? components.find((d) => d.name === '*')
      if (!descriptor?.hasChildren || !nestedMarkdownEditors.has(descriptor.Editor)) return
    }
    if (node.type === 'containerDirective' || node.type === 'leafDirective' || node.type === 'textDirective') {
      const descriptor = descriptors.directiveDescriptors.find((d) => d.testNode(node))
      if (descriptor && (!descriptor.hasChildren || !nestedMarkdownEditors.has(descriptor.Editor))) return
    }
    if (nested && (node.type === 'mdxJsxTextElement' || node.type === 'textDirective' || node.type === 'leafDirective')) {
      checkImport({ type: 'paragraph', children: node.children })
      return
    }
    node.children.forEach(checkImport)
  }

  function checkImport(child: Mdast.Nodes) {
    const visitor = findVisitor(child)
    if (!visitor) throw unsupportedNode(child)
    if (visitor.importChildren && 'children' in child) {
      checkChildren(child, visitor.importChildren === 'nested')
    } else if (child.type === 'paragraph') {
      // Only a custom visitor can tell us whether it consumes unsupported children or delegates them.
      // Avoid running it twice for ordinary paragraphs.
      try {
        checkChildren(child)
      } catch (error) {
        if (!(error instanceof UnrecognizedMarkdownConstructError)) throw error
        const paragraph = structuredClone(child)
        visit(paragraph, { getType: () => 'root', append: () => undefined }, { type: 'root', children: [paragraph] })
      }
    }
  }

  function visit(
    mdastNode: Mdast.RootContent | Mdast.Root,
    lexicalParent: LexicalNode | ImportPoint,
    mdastParent: Mdast.Parent | null,
    previousMdastSibling?: Mdast.Nodes,
    skipVisitors: Set<number> | null = null
  ) {
    const visitor = findVisitor(mdastNode, skipVisitors)
    if (!visitor) {
      // A matching visitor may delegate. Only consume its definition if a fallback actually runs.
      if (references && mdastNode.type === 'definition') {
        deferredDefinitions.push(mdastNode)
        return
      }
      if (references && (mdastNode.type === 'linkReference' || mdastNode.type === 'imageReference')) {
        const def = references.definitions.get(mdastNode.identifier)
        if (def) {
          references.used.add(def)
          const inline = inlineReference(mdastNode, def)
          if (inline.type === 'link' && mdastNode.type === 'linkReference') {
            formattingMap.set(inline, formattingMap.get(mdastNode) ?? 0)
            styleMap.set(inline, styleMap.get(mdastNode) ?? '')
          }
          visit(inline, lexicalParent, mdastParent, previousMdastSibling)
          return
        }
      }
      throw unsupportedNode(mdastNode)
    }

    // These visitors store their children for a separate editor. Resolve outer
    // definitions before that boundary, excluding middleware that delegated here.
    if (references?.rewriteNested && skipVisitors && isParent(mdastNode) && isNestedEditorParent(mdastNode)) {
      references.rewriteNested(mdastNode, (node) => findVisitor(node, skipVisitors) !== undefined)
    }

    if (visitor.importChildren === 'nested' && 'children' in mdastNode) checkChildren(mdastNode, true)

    visitor.visitNode({
      mdastNode,
      lexicalParent,
      mdastParent,
      previousMdastSibling,
      descriptors,
      metaData,
      actions: {
        visitChildren,
        nextVisitor() {
          visit(mdastNode, lexicalParent, mdastParent, previousMdastSibling, (skipVisitors ?? new Set()).add(visitors.indexOf(visitor)))
        },
        addAndStepInto(lexicalNode) {
          getImportPoint(lexicalParent).append(lexicalNode)
          if (isParent(mdastNode)) {
            visitChildren(mdastNode, lexicalNode)
          }
        },
        addFormatting(format, node) {
          if (!node) {
            if (isParent(mdastNode)) {
              node = mdastNode
            }
          }
          if (node) {
            formattingMap.set(node, format | (formattingMap.get(mdastParent!) ?? 0))
          }
        },
        removeFormatting(format, node) {
          if (!node) {
            if (isParent(mdastNode)) {
              node = mdastNode
            }
          }
          if (node) {
            formattingMap.set(node, format ^ (formattingMap.get(mdastParent!) ?? 0))
          }
        },
        getParentFormatting() {
          return formattingMap.get(mdastParent!) ?? 0
        },
        addStyle(style, node) {
          if (!node) {
            if (isParent(mdastNode)) {
              node = mdastNode
            }
          }
          if (node) {
            styleMap.set(node, style) // TODO: merge style,  | (styleMap.get(mdastParent!) ?? 0)
          }
        },
        getParentStyle() {
          return styleMap.get(mdastParent!) ?? ''
        }
      }
    })
  }

  visit(mdastRoot, root, null)
  for (const def of deferredDefinitions) {
    if (!references?.used.has(def)) throw new UnrecognizedMarkdownConstructError(`Unused definition: ${def.identifier}`)
  }
}
