import { $createTextNode } from 'lexical'
import { toMarkdown } from 'mdast-util-to-markdown'
import { Directives, directiveToMarkdown } from 'mdast-util-directive'
import { getImportPoint } from '../../utils/getImportPoint'
import { MdastImportVisitor } from '../../importMarkdownToLexical'
import { $createDirectiveNode } from './DirectiveNode'
import * as Mdast from 'mdast'

const DIRECTIVE_TYPES = new Set(['leafDirective', 'containerDirective', 'textDirective'])

/**
 * Determines if the given node is a HTML MDAST node.
 * @group HTML
 */
export function isMdastDirectivesNode(node: Mdast.Nodes): node is Directives {
  return DIRECTIVE_TYPES.has(node.type)
}

export const MdastDirectiveVisitor: (escapeUnknownTextDirectives?: boolean) => MdastImportVisitor<Directives> = (
  escapeUnknownTextDirectives
) => ({
  importChildren: 'nested',
  testNode: (node, { directiveDescriptors }) => {
    if (isMdastDirectivesNode(node)) {
      const descriptor = directiveDescriptors.find((candidate) => candidate.testNode(node))
      if (escapeUnknownTextDirectives && !descriptor && node.type === 'textDirective') {
        return true
      }
      return descriptor !== undefined
    }
    return false
  },
  visitNode({ lexicalParent, mdastNode, descriptors, actions }) {
    const isKnown = !escapeUnknownTextDirectives || descriptors.directiveDescriptors.some((d) => d.testNode(mdastNode))
    if (isKnown) {
      getImportPoint(lexicalParent).append($createDirectiveNode(mdastNode))
    } else {
      const parent = getImportPoint(lexicalParent)
      const name = `:${mdastNode.name}`
      parent.append($createTextNode(name))
      if (mdastNode.children.length) {
        parent.append($createTextNode('['))
        actions.visitChildren(mdastNode, lexicalParent)
        parent.append($createTextNode(']'))
      }
      if (mdastNode.attributes) {
        const literal = toMarkdown({ ...mdastNode, children: [] }, { extensions: [directiveToMarkdown()] }).trim()
        parent.append($createTextNode(literal.slice(name.length)))
      }
    }
  }
})
