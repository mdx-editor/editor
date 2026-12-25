import { $isListItemNode, $isListNode, ListItemNode } from '@lexical/list'
import { TaskMarkerNode } from './TaskMarkerNode'
import * as Mdast from 'mdast'
import { LexicalExportVisitor } from '../../exportMarkdownFromLexical'
import { $isElementNode, $isTextNode, $isDecoratorNode, $isLineBreakNode } from 'lexical'

export const LexicalListItemVisitor: LexicalExportVisitor<ListItemNode, Mdast.ListItem> = {
  testLexicalNode: $isListItemNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    const children = lexicalNode.getChildren()
    const firstChild = children[0]

    if (children.length === 1 && $isListNode(firstChild)) {
      // append the list after the paragraph of the previous list item
      const prevListItemNode = mdastParent.children.at(-1)
      // XXX: this is a hack to avoid errors with deeply nested lists - the approach will flatten them.
      // Deeply nested lists are still not supported, but at least no error will be thrown.
      if (prevListItemNode?.type !== 'listItem') {
        for (const item of firstChild.getChildren()) actions.visit(item, mdastParent)
      } else {
        if (firstChild.getListType() === 'number' && firstChild.getStart() !== 1) {
          prevListItemNode.spread = true
        }
        actions.visitChildren(lexicalNode, prevListItemNode)
      }
    } else {
      const marker = children.find((child) => child instanceof TaskMarkerNode)
      // nest the children in a paragraph for MDAST compatibility
      const listItem = actions.appendToParent(mdastParent, {
        type: 'listItem' as const,
        checked: marker?.isChecked() ?? lexicalNode.getChecked(),
        spread: false,
        children: []
      })
      if (listItem.type !== 'listItem') throw new Error('Expected a list item')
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
    }
  }
}
