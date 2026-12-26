import { $createListNode } from '@lexical/list'
import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListVisitor: MdastImportVisitor<Mdast.List> = {
  importChildren: 'direct',
  testNode: 'list',
  visitNode: function ({ mdastNode, lexicalParent, actions }): void {
    const listType = mdastNode.ordered ? 'number' : mdastNode.children.every((e) => typeof e.checked === 'boolean') ? 'check' : 'bullet'
    const lexicalNode = $createListNode(listType, mdastNode.start ?? undefined)

    getImportPoint(lexicalParent).append(lexicalNode)
    actions.visitChildren(mdastNode, lexicalNode)
  }
}
