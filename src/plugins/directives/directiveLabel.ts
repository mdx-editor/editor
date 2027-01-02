import { $createParagraphNode, $getState, $isParagraphNode, $setState, createState, type ParagraphNode, type TextNode } from 'lexical'
import * as Mdast from 'mdast'
import type { Handle, Options as ToMarkdownExtension } from 'mdast-util-to-markdown'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

// mdast keeps the `[title]` of a container directive as a flagged first paragraph. Lexical would drop the flag.
const directiveLabel = createState('mdxDirectiveLabel', { parse: (value) => value === true, resetOnCopyNode: true })

// The serializer does not enter `phrasing` for a label, so most of its escaping rules would not apply.
function inPhrasing(handler: Handle): Handle {
  const wrapped: Handle & { peek?: Handle } = (node, parent, state, info) => {
    const enter = state.enter
    state.enter = (construct) => {
      const exit = enter(construct)
      if (construct !== 'containerDirectiveLabel' && construct !== 'leafDirectiveLabel') return exit
      const exitPhrasing = enter('phrasing')
      return () => {
        exitPhrasing()
        exit()
      }
    }
    try {
      return handler(node, parent, state, info)
    } finally {
      state.enter = enter
    }
  }
  wrapped.peek = (handler as typeof wrapped).peek
  return wrapped
}

export function escapeDirectiveLabels(extension: ToMarkdownExtension): ToMarkdownExtension {
  const handlers: Record<string, Handle> = { ...extension.handlers }
  for (const type of ['containerDirective', 'leafDirective']) handlers[type] = inPhrasing(handlers[type])
  return { ...extension, handlers }
}

// Brackets cannot be escaped in inline code, and an unbalanced one ends the label early.
function breaksLabel(text: TextNode) {
  if (!text.hasFormat('code')) return false
  let open = 0
  for (const character of text.getTextContent().replace(/\\[[\]\\]/g, '')) {
    if (character === '[') open++
    else if (character === ']' && open-- === 0) return true
  }
  return open !== 0
}

export const MdastDirectiveLabelVisitor: MdastImportVisitor<Mdast.Paragraph> = {
  importChildren: 'direct',
  testNode: (node) => node.type === 'paragraph' && Boolean(node.data?.directiveLabel),
  visitNode: ({ actions }) => {
    actions.addAndStepInto($setState($createParagraphNode(), directiveLabel, true))
  },
  priority: 1
}

export const LexicalDirectiveLabelVisitor: LexicalExportVisitor<ParagraphNode, Mdast.Paragraph> = {
  // A label is only a label as the first paragraph.
  testLexicalNode: (node): node is ParagraphNode =>
    $isParagraphNode(node) &&
    node.getPreviousSibling() === null &&
    $getState(node, directiveLabel) &&
    !node.getAllTextNodes().some(breaksLabel),
  visitLexicalNode: ({ actions }) => {
    actions.addAndStepInto('paragraph', { data: { directiveLabel: true } })
  },
  priority: 1
}
