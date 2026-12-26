import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'
import { $createTableNode } from './TableNode'

export const MdastTableVisitor: MdastImportVisitor<Mdast.Table> = {
  importChildren: 'nested',
  testNode: 'table',
  visitNode({ mdastNode, lexicalParent }) {
    getImportPoint(lexicalParent).append($createTableNode(mdastNode))
  }
}
