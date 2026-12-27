import { $isLineBreakNode, LineBreakNode } from 'lexical'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const LexicalLinebreakVisitor: LexicalExportVisitor<LineBreakNode, Mdast.Break | Mdast.Text> = {
  testLexicalNode: $isLineBreakNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    const next = lexicalNode.getNextSibling()
    // Neither rule below applies in a link: its text never ends the block, and it cannot contain a paragraph break.
    const inLink = lexicalNode.getParent()?.isInline()
    // Markdown has no hard break at the end of a block. Consecutive newlines separate paragraphs, including in list items.
    if (!inLink && (!next || $isLineBreakNode(next) || $isLineBreakNode(lexicalNode.getPreviousSibling()))) {
      actions.appendToParent(mdastParent, { type: 'text', value: '\n' })
    } else {
      actions.appendToParent(mdastParent, { type: 'break' })
    }
  }
}
