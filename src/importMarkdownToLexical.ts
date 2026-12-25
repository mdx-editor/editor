import { getImportPoint } from './utils/getImportPoint'
import type { LexicalNode } from 'lexical'
import * as Mdast from 'mdast'
import { fromMarkdown, type Extension as FromMarkdownExtension } from 'mdast-util-from-markdown'
import { toMarkdown } from 'mdast-util-to-markdown'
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
}

function isParent(node: unknown): node is Mdast.Parent {
  return typeof node === 'object' && node !== null && 'children' in node && Array.isArray(node.children)
}

function resolveReferenceDefinitions(mdastRoot: Mdast.Root, hasVisitor: (node: Mdast.Nodes) => boolean): Mdast.Root {
  const definitions = new Map<string, Mdast.Definition>()

  const all: Mdast.Definition[] = []
  const collect = (node: Mdast.Nodes) => {
    if (node.type === 'definition') {
      all.push(node)
      if (!node.identifier.startsWith('^') && !definitions.has(node.identifier)) definitions.set(node.identifier, node)
    }
    if (isParent(node)) node.children.forEach(collect)
  }

  collect(mdastRoot)
  if (definitions.size === 0) return mdastRoot

  const used = new Set<Mdast.Definition>()
  const markUsed = (node: Mdast.Nodes) => {
    if ((node.type === 'linkReference' || node.type === 'imageReference') && !hasVisitor(node)) {
      const def = definitions.get(node.identifier)
      if (def) used.add(def)
    }
    if (isParent(node)) node.children.forEach(markUsed)
  }

  markUsed(mdastRoot)
  // a definition that would be left over fails the import, so leave the whole tree as parsed
  if (used.size === 0 || all.some((def) => !used.has(def) && !hasVisitor(def))) return mdastRoot

  const rewrite = <T extends Mdast.Nodes>(node: T): T => {
    if (!isParent(node)) return node
    const children: Mdast.Nodes[] = []
    for (const child of node.children) {
      if (child.type === 'definition') {
        if (!used.has(child) || hasVisitor(child)) children.push(child)
        continue
      }
      if ((child.type === 'linkReference' || child.type === 'imageReference') && !hasVisitor(child)) {
        const def = definitions.get(child.identifier)
        if (def) {
          children.push(
            child.type === 'linkReference'
              ? { type: 'link', url: def.url, title: def.title ?? null, position: child.position, children: rewrite(child).children }
              : { type: 'image', url: def.url, title: def.title ?? null, alt: child.alt ?? null, position: child.position }
          )
          continue
        }
      }
      children.push(rewrite(child))
    }
    return { ...node, children }
  }

  return rewrite(mdastRoot)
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
      const nested =
        inherited ||
        node.type === 'containerDirective' ||
        node.type === 'textDirective' ||
        node.type === 'leafDirective' ||
        node.type === 'table' ||
        ((node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') && (node.name === null || !isHtmlTagName(node.name)))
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

  mdastRoot = resolveReferenceDefinitions(mdastRoot, (node) =>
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

  importMdastTreeToLexical({ root, mdastRoot, visitors, ...descriptors })
}

export function importMdastTreeToLexical({ root, mdastRoot, visitors, ...descriptors }: MdastTreeImportOptions): void {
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
    mdastNode.children.forEach((child) => {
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
      visit(child, lexicalParent, mdastNode)
    })
  }

  function visit(
    mdastNode: Mdast.RootContent | Mdast.Root,
    lexicalParent: LexicalNode | ImportPoint,
    mdastParent: Mdast.Parent | null,
    skipVisitors: Set<number> | null = null
  ) {
    const visitor = findVisitor(mdastNode, skipVisitors)
    if (!visitor) {
      try {
        throw new UnrecognizedMarkdownConstructError(`Unsupported markdown syntax: ${toMarkdown(mdastNode)}`)
      } catch (_e) {
        throw new UnrecognizedMarkdownConstructError(
          `Parsing of the following markdown structure failed: ${JSON.stringify({
            type: mdastNode.type,
            name: 'name' in mdastNode ? mdastNode.name : 'N/A'
          })}`
        )
      }
    }

    visitor.visitNode({
      mdastNode,
      lexicalParent,
      mdastParent,
      descriptors,
      metaData,
      actions: {
        visitChildren,
        nextVisitor() {
          visit(mdastNode, lexicalParent, mdastParent, (skipVisitors ?? new Set()).add(visitors.indexOf(visitor)))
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
}
