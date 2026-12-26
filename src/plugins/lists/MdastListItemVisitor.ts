import { $createListItemNode, $isListNode } from '@lexical/list'
import { $createTaskMarkerNode } from './TaskMarkerNode'
import { $createContinuation } from './listContinuation'
import { getImportPoint } from '../../utils/getImportPoint'
import * as Mdast from 'mdast'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListItemVisitor: MdastImportVisitor<Mdast.ListItem> = {
  importChildren: 'direct',
  testNode: 'listItem',
  visitNode({ mdastNode, actions, lexicalParent }) {
    const checklist = 'getKey' in lexicalParent && $isListNode(lexicalParent) && lexicalParent.getListType() === 'check'
    const item = $createListItemNode(checklist ? (mdastNode.checked ?? false) : undefined)
    if (!checklist && typeof mdastNode.checked === 'boolean') item.append($createTaskMarkerNode(mdastNode.checked))
    const parent = getImportPoint(lexicalParent)
    parent.append(item)
    let start = 0
    const visitBlocks = (end: number) => {
      if (start === end) return
      const target = start === 0 ? item : $createContinuation()
      if (target !== item) parent.append(target)
      actions.visitChildren({ ...mdastNode, children: mdastNode.children.slice(start, end) }, target)
    }
    for (const [index, child] of mdastNode.children.entries()) {
      if (child.type !== 'list') continue
      visitBlocks(index)
      const wrapper = $createListItemNode()
      parent.append(wrapper)
      actions.visitChildren({ ...mdastNode, children: [child] }, wrapper)
      start = index + 1
    }
    visitBlocks(mdastNode.children.length)
  }
}
