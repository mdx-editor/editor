import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'
import { MdastHTMLVisitor } from '../core/MdastHTMLVisitor'
import { $createImageNode } from './ImageNode'
import { MdxJsxTextElement, MdxJsxFlowElement } from 'mdast-util-mdx'
import { $createParagraphNode, RootNode } from 'lexical'

export const MdastImageVisitor: MdastImportVisitor<Mdast.Image> = {
  testNode: 'image',
  visitNode({ mdastNode, actions }) {
    actions.addAndStepInto(
      $createImageNode({
        src: mdastNode.url,
        altText: mdastNode.alt ?? '',
        title: mdastNode.title ?? ''
      })
    )
  }
}

export const MdastHtmlImageVisitor: MdastImportVisitor<Mdast.Html> = {
  testNode: (node) => {
    return node.type === 'html' && node.value.trim().startsWith('<img')
  },
  visitNode({ mdastNode, lexicalParent }) {
    // A DOMParser document is inert: unlike innerHTML on a live-document element, it does not load
    // the image, so event handlers such as onerror cannot fire.
    const img = new DOMParser().parseFromString(mdastNode.value, 'text/html').querySelector('img')

    if (!img) {
      throw new Error('Invalid HTML image')
    }

    const src = img.src
    const altText = img.alt
    const title = img.title
    const width = img.width
    const height = img.height

    const image = $createImageNode({
      src: src || '',
      altText,
      title,
      width: width || undefined,
      height: height || undefined
    })

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode()
      paragraph.append(image)
      ;(lexicalParent as RootNode).append(paragraph)
    } else {
      ;(lexicalParent as RootNode).append(image)
    }
  }
}

function getAttributeValue(node: MdxJsxTextElement | MdxJsxFlowElement, attributeName: string) {
  const attribute = node.attributes.find((a) => a.type === 'mdxJsxAttribute' && a.name === attributeName)
  if (!attribute) {
    return undefined
  }
  return typeof attribute.value === 'string' ? attribute.value : undefined
}

export const MdastJsxImageVisitor: MdastImportVisitor<MdxJsxTextElement | MdxJsxFlowElement> = {
  testNode: (node) => {
    return (node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement') && node.name === 'img'
  },
  visitNode(context) {
    const { mdastNode, lexicalParent } = context
    // Keep dynamic attributes as MDX. The image editor only understands literal values.
    if (mdastNode.attributes.some((attr) => attr.type !== 'mdxJsxAttribute' || typeof attr.value !== 'string')) {
      MdastHTMLVisitor.visitNode({ ...context, mdastNode: { ...mdastNode, name: 'img' } })
      return
    }
    const src = getAttributeValue(mdastNode, 'src')
    if (!src) {
      return
    }

    const altText = getAttributeValue(mdastNode, 'alt') ?? ''
    const title = getAttributeValue(mdastNode, 'title')
    const height = getAttributeValue(mdastNode, 'height')
    const width = getAttributeValue(mdastNode, 'width')

    const rest = mdastNode.attributes.filter((a) => {
      return a.type === 'mdxJsxAttribute' && !['src', 'alt', 'title', 'height', 'width'].includes(a.name)
    })

    const image = $createImageNode({
      src,
      altText,
      title,
      width: width ? parseInt(width, 10) : undefined,
      height: height ? parseInt(height, 10) : undefined,
      rest
    })

    if (lexicalParent.getType() === 'root') {
      const paragraph = $createParagraphNode()
      paragraph.append(image)
      ;(lexicalParent as RootNode).append(paragraph)
    } else {
      ;(lexicalParent as RootNode).append(image)
    }
  }
}
