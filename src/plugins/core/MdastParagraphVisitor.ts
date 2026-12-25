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
      const mdastNodeIndex = mdastParent?.children.indexOf(mdastNode) ?? -1
      const previousMdastSibling = mdastNodeIndex > 0 ? mdastParent?.children.at(mdastNodeIndex - 1) : undefined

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
