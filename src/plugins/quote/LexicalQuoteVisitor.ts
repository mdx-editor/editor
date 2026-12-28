import { $isQuoteNode, QuoteNode } from '@lexical/rich-text'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const LexicalQuoteVisitor: LexicalExportVisitor<QuoteNode, Mdast.Blockquote> = {
  testLexicalNode: $isQuoteNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    // Custom visitors can join a new node with the one before it, so the children go into the returned node.
    const quote = actions.appendToParent(mdastParent, { type: 'blockquote', children: [] })
    if (!('children' in quote)) return
    let paragraph: Mdast.Nodes | null = null
    for (const child of lexicalNode.getChildren()) {
      if (!child.isInline()) {
        paragraph = null
        actions.visit(child, quote)
        continue
      }
      // Imported quotes hold paragraphs, but quotes created in the editor hold their text directly.
      paragraph ??= actions.appendToParent(quote, { type: 'paragraph', children: [] })
      if ('children' in paragraph) actions.visit(child, paragraph)
    }
  }
}
