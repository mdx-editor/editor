import { $createListItemNode, $setTaskListItemChecked, ListNode } from '@lexical/list'
import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListItemVisitor: MdastImportVisitor<Mdast.ListItem> = {
  testNode: 'listItem',
  visitNode({ mdastNode, actions, lexicalParent }) {
    if ((lexicalParent as ListNode).getListType() === 'check') {
      actions.addAndStepInto($createListItemNode(mdastNode.checked ?? false))
      return
    }
    const listItem = $createListItemNode()
    actions.addAndStepInto(listItem)
    if (typeof mdastNode.checked === 'boolean') {
      $setTaskListItemChecked(listItem, mdastNode.checked)
    }
  }
}
