import { $isRootNode, RootNode as LexicalRootNode } from 'lexical'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const LexicalRootVisitor = {
  testLexicalNode: $isRootNode,
  visitLexicalNode: ({ actions }) => {
    actions.addAndStepInto('root')
  }
} satisfies LexicalExportVisitor<LexicalRootNode, Mdast.Root>
