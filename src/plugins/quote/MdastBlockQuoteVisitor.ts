import { $createQuoteNode } from '@lexical/rich-text'
import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastBlockQuoteVisitor: MdastImportVisitor<Mdast.Blockquote> = {
  importChildren: 'direct',
  testNode: 'blockquote',
  visitNode({ actions }) {
    actions.addAndStepInto($createQuoteNode())
  }
}
