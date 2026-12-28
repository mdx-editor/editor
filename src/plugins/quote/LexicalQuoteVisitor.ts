import { $isQuoteNode, QuoteNode } from '@lexical/rich-text'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const LexicalQuoteVisitor: LexicalExportVisitor<QuoteNode, Mdast.Blockquote> = {
  testLexicalNode: $isQuoteNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    const quote: Mdast.Blockquote = { type: 'blockquote', children: [] }
    actions.appendToParent(mdastParent, quote)
    let paragraph: Mdast.Paragraph | null = null
    for (const child of lexicalNode.getChildren()) {
      if (!child.isInline()) {
        paragraph = null
        actions.visit(child, quote)
        continue
      }
      // Imported quotes hold paragraphs, but quotes created in the editor hold their text directly.
      if (!paragraph) {
        paragraph = { type: 'paragraph', children: [] }
        actions.appendToParent(quote, paragraph)
      }
      actions.visit(child, paragraph)
    }
  }
}
