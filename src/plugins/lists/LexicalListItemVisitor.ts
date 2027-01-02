import { $isListItemNode, $isListNode, ListItemNode } from '@lexical/list'
import { $isContinuation } from './listContinuation'
import { TaskMarkerNode } from './TaskMarkerNode'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'
import { $isElementNode, $isTextNode, $isDecoratorNode, $isLineBreakNode } from 'lexical'

export const LexicalListItemVisitor: LexicalExportVisitor<ListItemNode, Mdast.ListItem> = {
  testLexicalNode: $isListItemNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    const children = lexicalNode.getChildren()
    const firstChild = children[0]

    const marker = children.find((child) => child instanceof TaskMarkerNode)
    const previous = mdastParent.children.at(-1)
    const nested = $isListNode(firstChild)
    const continuation = (nested || $isContinuation(lexicalNode)) && previous?.type === 'listItem'
    if (continuation && !nested) {
      previous.spread = true
    }
    const listItem = continuation
      ? previous
      : actions.appendToParent(mdastParent, {
          type: 'listItem' as const,
          checked: marker?.isChecked() ?? lexicalNode.getChecked(),
          spread: false,
          children: []
        })
    if (listItem.type !== 'listItem') throw new Error('Expected a list item')
    const start = listItem.children.length
    let surroundingParagraph: Mdast.Paragraph | null = null
    for (const child of children) {
      if ($isTextNode(child) || $isLineBreakNode(child) || (child.isInline() && ($isElementNode(child) || $isDecoratorNode(child)))) {
        if (!surroundingParagraph) {
          const paragraph = actions.appendToParent(listItem, { type: 'paragraph', children: [] })
          if (paragraph.type !== 'paragraph') throw new Error('Expected a list item paragraph')
          surroundingParagraph = paragraph
        }
        if (child !== marker) actions.visit(child, surroundingParagraph)
      } else {
        surroundingParagraph = null
        actions.visit(child, listItem)
      }
    }
    // Markdown only reads a checkbox that has text after it, so give an empty item an encoded space.
    const content = listItem.children.at(0)
    if (typeof listItem.checked === 'boolean' && (!content || (content.type === 'paragraph' && !content.children.length))) {
      listItem.children.splice(0, content ? 1 : 0, { type: 'paragraph', children: [{ type: 'text', value: ' ' }] })
    }
    // Without a blank line, only a list that starts at 1 can follow text.
    for (let i = Math.max(1, start); i < listItem.children.length && !listItem.spread; i++) {
      const child = listItem.children[i]
      if (child.type === 'list' && child.ordered && child.start !== 1) listItem.spread = true
    }
  }
}
