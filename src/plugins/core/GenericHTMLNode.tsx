import {
  $applyNodeReplacement,
  DOMConversionMap,
  DOMExportOutput,
  EditorConfig,
  ElementNode,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  SerializedElementNode,
  Spread
} from 'lexical'
import { type MdastHTMLNode, MdxNodeType, htmlTags } from './MdastHTMLNode'
import { isHtmlTagRenderable, sanitizeHtmlAttributes } from './htmlSanitization'

/**
 * All recognized HTML tags.
 * @group HTML
 */
export type KnownHTMLTagType = (typeof htmlTags)[number]

/** @internal */
export const TYPE_NAME = 'generic-html' as const

/**
 * A serialized representation of a {@link GenericHTMLNode}.
 * @group HTML
 */
export type SerializedGenericHTMLNode = Spread<
  {
    tag: KnownHTMLTagType
    type: 'generic-html'
    mdxType: MdxNodeType
    attributes: MdastHTMLNode['attributes']
    version: 1
  },
  SerializedElementNode
>

/**
 * A Lexical node that represents a generic HTML element. Use {@link $createGenericHTMLNode} to construct one.
 * The generic HTML node is used as a "fallback" for HTML elements that are not explicitly supported by the editor.
 * @group HTML
 */
export class GenericHTMLNode extends ElementNode {
  /** @internal */
  __tag: KnownHTMLTagType
  /** @internal */
  __nodeType: MdxNodeType
  /** @internal */
  __attributes: MdastHTMLNode['attributes']

  /** @internal */
  static getType(): string {
    return TYPE_NAME
  }

  /** @internal */
  static clone(node: GenericHTMLNode): GenericHTMLNode {
    return new GenericHTMLNode(node.__tag, node.__nodeType, node.__attributes, node.__key)
  }

  /**
   * Constructs a new {@link GenericHTMLNode} with the specified MDAST HTML node as the object to edit.
   */
  constructor(tag: KnownHTMLTagType, type: MdxNodeType, attributes: MdastHTMLNode['attributes'], key?: NodeKey) {
    super(key)
    this.__tag = tag
    this.__nodeType = type
    this.__attributes = attributes
  }

  getTag(): KnownHTMLTagType {
    return this.__tag
  }

  getNodeType(): MdxNodeType {
    return this.__nodeType
  }

  getAttributes(): MdastHTMLNode['attributes'] {
    return this.__attributes
  }

  updateAttributes(attributes: MdastHTMLNode['attributes']): void {
    const self = this.getWritable()
    self.__attributes = attributes
  }

  getStyle(): string {
    const value = this.__attributes.find((attribute) => attribute.type === 'mdxJsxAttribute' && attribute.name === 'style')?.value
    return typeof value === 'string' ? value : ''
  }

  // View

  // The markdown can come from an untrusted author, so the view gets a sanitized copy of the
  // element. __attributes stays unchanged, so the exported markdown matches the source.
  createDOM(_config: EditorConfig, editor: LexicalEditor): HTMLElement {
    const tag = this.__tag
    if (!isHtmlTagRenderable(tag, editor)) {
      const placeholder = document.createElement(this.isInline() ? 'span' : 'div')
      placeholder.setAttribute('data-mdx-blocked-tag', tag)
      return placeholder
    }
    const element = document.createElement(tag)
    for (const { name, value } of sanitizeHtmlAttributes(this.__attributes, tag)) {
      element.setAttribute(name, value)
    }
    return element
  }

  updateDOM(): boolean {
    return false
  }

  static importDOM(): DOMConversionMap | null {
    // TODO: take the implementation of convertHeadingElement from headingsPlugin
    return {}
  }

  exportDOM(editor: LexicalEditor): DOMExportOutput {
    // TODO
    const { element } = super.exportDOM(editor)

    // this.getFormatType()
    /*
    if (element && isHTMLElement(element)) {
      if (this.isEmpty()) element.append(document.createElement('br'))

      const formatType = this.getFormatType()
      element.style.textAlign = formatType

      const direction = this.getDirection()
      if (direction) {
        element.dir = direction
      }
    }*/

    return {
      element
    }
  }

  static importJSON(serializedNode: SerializedGenericHTMLNode): GenericHTMLNode {
    const node = $createGenericHTMLNode(serializedNode.tag, serializedNode.mdxType, serializedNode.attributes)
    node.setFormat(serializedNode.format)
    node.setIndent(serializedNode.indent)
    node.setDirection(serializedNode.direction)
    return node
  }

  exportJSON(): SerializedGenericHTMLNode {
    return {
      ...super.exportJSON(),
      tag: this.getTag(),
      attributes: this.__attributes,
      mdxType: this.__nodeType,
      type: TYPE_NAME,
      version: 1
    }
  }

  /*
  // Mutation
  insertNewAfter(selection?: RangeSelection, restoreSelection = true): ParagraphNode | GenericHTMLNode {
    const anchorOffset = selection ? selection.anchor.offset : 0
    const newElement =
      anchorOffset > 0 && anchorOffset < this.getTextContentSize() ? $createHeadingNode(this.getTag()) : $createParagraphNode()
    const direction = this.getDirection()
    newElement.setDirection(direction)
    this.insertAfter(newElement, restoreSelection)
    return newElement
  }

  collapseAtStart(): true {
    const newElement = !this.isEmpty() ? $createHeadingNode(this.getTag()) : $createParagraphNode()
    const children = this.getChildren()
    children.forEach((child) => newElement.append(child))
    this.replace(newElement)
    return true
  }*/

  extractWithChild(): boolean {
    return true
  }

  // Lexical checks the text node's immediate parent. At the start of a link,
  // the first inline tag must respect the link's insertion boundary too.
  canInsertTextBefore(): boolean {
    return !this.isInline() || this.getPreviousSibling() !== null || (this.getParent()?.canInsertTextBefore() ?? true)
  }

  isInline(): boolean {
    return this.__nodeType === 'mdxJsxTextElement'
  }
}

/**
 * Creates a new {@link GenericHTMLNode} with the specified MDAST HTML node as the object to edit.
 * @group HTML
 */
export function $createGenericHTMLNode(tag: KnownHTMLTagType, type: MdxNodeType, attributes: MdastHTMLNode['attributes']): GenericHTMLNode {
  return $applyNodeReplacement(new GenericHTMLNode(tag, type, attributes))
}

/**
 * Determines if the specified node is a {@link GenericHTMLNode}.
 * @group HTML
 */
export function $isGenericHTMLNode(node: LexicalNode | null | undefined): node is GenericHTMLNode {
  return node instanceof GenericHTMLNode
}
