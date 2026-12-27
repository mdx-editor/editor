import { MdxJsxTextElement } from 'mdast-util-mdx'
import { $createLexicalJsxNode } from './LexicalJsxNode'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'
import { MdxJsxFlowElement } from 'mdast-util-mdx-jsx'
import { getComponentImport } from './imports'

export const MdastMdxJsxElementVisitor: MdastImportVisitor<MdxJsxTextElement | MdxJsxFlowElement> = {
  importChildren: 'nested',
  testNode: (node, { jsxComponentDescriptors }) => {
    if (node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement') {
      const descriptor =
        jsxComponentDescriptors.find((candidate) => candidate.name === node.name) ??
        jsxComponentDescriptors.find((candidate) => candidate.name === '*')
      return descriptor !== undefined
    }
    return false
  },
  visitNode({ lexicalParent, mdastNode, metaData }) {
    getImportPoint(lexicalParent).append(
      $createLexicalJsxNode(
        mdastNode,
        getComponentImport(mdastNode) ?? (mdastNode.name ? metaData.importDeclarations[mdastNode.name.split('.')[0]] : undefined)
      )
    )
  },
  priority: -200,
  jsxKindReconciliationOwner: true
}
