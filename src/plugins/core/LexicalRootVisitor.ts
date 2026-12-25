import { $isRootNode, RootNode as LexicalRootNode } from 'lexical'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const LexicalRootVisitor = {
  testLexicalNode: $isRootNode,
  visitLexicalNode: ({ actions, lexicalNode, mdastParent }) => {
    actions.visitChildren(lexicalNode, mdastParent)
  }
} satisfies LexicalExportVisitor<LexicalRootNode, Mdast.Root>
