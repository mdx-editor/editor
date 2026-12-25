import { $createParagraphNode, $createLineBreakNode } from 'lexical'
import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

const lexicalTypesThatShouldSkipParagraphs = new Set(['listitem', 'admonition'])

export const MdastParagraphVisitor: MdastImportVisitor<Mdast.Paragraph> = {
  testNode: 'paragraph',
  visitNode: function ({ mdastNode, mdastParent, lexicalParent, actions }): void {
    // markdown inserts paragraphs in lists. lexical does not.
    const parentType = lexicalParent.getType()

    if (lexicalTypesThatShouldSkipParagraphs.has(parentType)) {
      let previousIndex = (mdastParent?.children.indexOf(mdastNode) ?? -1) - 1
      // MdastListVisitor moves nested lists out of the item, so look past them for the text this paragraph follows
      if (mdastParent?.type === 'listItem') {
        while (mdastParent.children[previousIndex]?.type === 'list') previousIndex--
      }
      const previousMdastSibling = mdastParent?.children[previousIndex]

      if (parentType === 'listitem' && previousMdastSibling?.type === 'paragraph') {
        const parent = getImportPoint(lexicalParent)
        parent.append($createLineBreakNode())
        parent.append($createLineBreakNode())
      }
      actions.visitChildren(mdastNode, lexicalParent)
    } else {
      actions.addAndStepInto($createParagraphNode())
    }
  }
}
