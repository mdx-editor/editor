import { $isListItemNode, $isListNode, ListNode } from '@lexical/list'
import { $isParagraphNode, type LexicalNode } from 'lexical'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'

function $getOnlyList(item: LexicalNode | undefined) {
  if (!$isListItemNode(item) || item.getChildrenSize() !== 1) return null
  const child = item.getFirstChild()
  return $isListNode(child) ? child : null
}

export const LexicalListVisitor: LexicalExportVisitor<ListNode, Mdast.List> = {
  testLexicalNode: $isListNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    const items = lexicalNode.getChildren()
    // Markdown needs adjacent lists to choose distinct delimiters for a numbering restart.
    const separator = lexicalNode.getPreviousSibling()
    if (lexicalNode.getListType() === 'number' && $isParagraphNode(separator) && separator.isEmpty()) {
      const before = mdastParent.children.at(-2)
      const last = mdastParent.children.at(-1)
      if (before?.type === 'list' && before.ordered && last?.type === 'paragraph' && !last.children.length) {
        mdastParent.children.pop()
      }
    }
    const { length } = mdastParent.children
    // Markdown can't skip a list level, so a deeper list with no item above it moves up. It keeps its own type.
    let index = 0
    for (let list = $getOnlyList(items[index]); list; list = $getOnlyList(items[index])) {
      actions.visit(list, mdastParent)
      index++
    }
    if (index === items.length) return

    const ordered = lexicalNode.getListType() === 'number'
    const previous = mdastParent.children.at(-1)
    const list =
      mdastParent.children.length > length &&
      previous?.type === 'list' &&
      previous.ordered === ordered &&
      (!ordered || (previous.start ?? 1) + previous.children.length === lexicalNode.getStart())
        ? previous
        : actions.appendToParent(mdastParent, {
            type: 'list',
            ordered,
            ...(ordered ? { start: lexicalNode.getStart() } : {}),
            spread: false,
            children: []
          })
    if (list.type !== 'list') throw new Error('Expected a list')
    for (; index < items.length; index++) actions.visit(items[index], list)
  }
}
