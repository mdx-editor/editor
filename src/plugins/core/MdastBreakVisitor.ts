import { $createLineBreakNode } from 'lexical'
import * as Mdast from 'mdast'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'

export const MdastBreakVisitor: MdastImportVisitor<Mdast.Break> = {
  testNode: 'break',
  visitNode: function ({ lexicalParent }): void {
    getImportPoint(lexicalParent).append($createLineBreakNode())
  }
}
