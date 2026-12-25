import { $createListItemNode, $createListNode, $isListItemNode } from '@lexical/list'
import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListVisitor: MdastImportVisitor<Mdast.List> = {
  testNode: 'list',
  visitNode: function ({ mdastNode, lexicalParent, actions }): void {
    const listType = mdastNode.ordered ? 'number' : mdastNode.children.every((e) => typeof e.checked === 'boolean') ? 'check' : 'bullet'
    const lexicalNode = $createListNode(listType, mdastNode.start ?? undefined)

    if ('getKey' in lexicalParent && $isListItemNode(lexicalParent)) {
      const dedicatedParent = $createListItemNode()
      dedicatedParent.append(lexicalNode)
      lexicalParent.insertAfter(dedicatedParent)
    } else {
      getImportPoint(lexicalParent).append(lexicalNode)
    }

    actions.visitChildren(mdastNode, lexicalNode)
  }
}
