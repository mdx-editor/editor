import { $createListItemNode, $createListNode, $isListItemNode } from '@lexical/list'
import { ElementNode } from 'lexical'
import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListVisitor: MdastImportVisitor<Mdast.List> = {
  testNode: 'list',
  visitNode: function ({ mdastNode, lexicalParent, actions }): void {
    // A check list puts a checkbox on every item, so only an all-task bullet list becomes one.
    // Task items inside an ordered or mixed list keep their own checkbox (see MdastListItemVisitor).
    const allTasks = mdastNode.children.length > 0 && mdastNode.children.every((e) => typeof e.checked === 'boolean')
    const listType = mdastNode.ordered ? 'number' : allTasks ? 'check' : 'bullet'
    const lexicalNode = $createListNode(listType, mdastNode.start ?? undefined)

    if ($isListItemNode(lexicalParent)) {
      const dedicatedParent = $createListItemNode()
      dedicatedParent.append(lexicalNode)
      lexicalParent.insertAfter(dedicatedParent)
    } else {
      ;(lexicalParent as ElementNode).append(lexicalNode)
    }

    actions.visitChildren(mdastNode, lexicalNode)
  }
}
