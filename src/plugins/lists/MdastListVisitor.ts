import { $createListNode } from '@lexical/list'
import { $createParagraphNode } from 'lexical'
import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastListVisitor: MdastImportVisitor<Mdast.List> = {
  importChildren: 'direct',
  testNode: 'list',
  visitNode: function ({ mdastNode, previousMdastSibling: previous, lexicalParent, actions }): void {
    const listType = mdastNode.ordered ? 'number' : mdastNode.children.every((e) => typeof e.checked === 'boolean') ? 'check' : 'bullet'
    const lexicalNode = $createListNode(listType, mdastNode.start ?? undefined)

    const parent = getImportPoint(lexicalParent)
    // Lexical merges adjacent ordered lists even when the second restarts numbering.
    if (
      mdastNode.ordered &&
      previous?.type === 'list' &&
      previous.ordered &&
      (previous.start ?? 1) + previous.children.length !== lexicalNode.getStart()
    ) {
      parent.append($createParagraphNode())
    }
    parent.append(lexicalNode)
    actions.visitChildren(mdastNode, lexicalNode)
  }
}
