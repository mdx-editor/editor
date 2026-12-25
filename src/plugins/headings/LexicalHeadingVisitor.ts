import { $isHeadingNode, HeadingNode } from '@lexical/rich-text'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

export const headingDepth = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 } as const

export const LexicalHeadingVisitor: LexicalExportVisitor<HeadingNode, Mdast.Heading> = {
  testLexicalNode: $isHeadingNode,
  visitLexicalNode: ({ lexicalNode, actions }) => {
    const depth = headingDepth[lexicalNode.getTag()]
    actions.addAndStepInto('heading', { depth })
  }
}
