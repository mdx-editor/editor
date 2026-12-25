import { MdxFlowExpression, MdxTextExpression } from 'mdast-util-mdx'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'
import { $createLexicalMdxExpressionNode } from './LexicalMdxExpressionNode'

export const MdastMdxExpressionVisitor: MdastImportVisitor<MdxTextExpression | MdxFlowExpression> = {
  testNode: (node) => node.type === 'mdxTextExpression' || node.type === 'mdxFlowExpression',
  visitNode({ lexicalParent, mdastNode }) {
    getImportPoint(lexicalParent).append($createLexicalMdxExpressionNode(mdastNode.value, mdastNode.type))
  },
  priority: -200
}
