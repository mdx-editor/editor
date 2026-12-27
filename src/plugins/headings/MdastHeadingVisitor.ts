import { $createHeadingNode } from '@lexical/rich-text'
import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastHeadingVisitor: MdastImportVisitor<Mdast.Heading> = {
  importChildren: 'direct',
  testNode: 'heading',
  visitNode: function ({ mdastNode, actions }): void {
    actions.addAndStepInto($createHeadingNode(`h${mdastNode.depth}`))
  }
}
