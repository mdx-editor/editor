import { nestedMarkdownEditors } from '../utils/nestedMarkdownEditors'
/* oxlint-disable typescript/no-unsafe-assignment */
import React from 'react'
import { NestedLexicalEditor, useNestedEditorContext } from '../plugins/core/NestedLexicalEditor'
import { DirectiveDescriptor } from '../plugins/directives'
import { ContainerDirective } from 'mdast-util-directive'

export const ADMONITION_TYPES = ['note', 'tip', 'danger', 'info', 'caution'] as const
/** @internal */
export type AdmonitionKind = (typeof ADMONITION_TYPES)[number]

/**
 * Pass this descriptor to the `directivesPlugin` `directiveDescriptors` parameter to enable {@link https://docusaurus.io/docs/markdown-features/admonitions | markdown admonitions}.
 *
 * @example
 * ```tsx
 * <MDXEditor
 *  plugins={[
 *   directivesPlugin({ directiveDescriptors: [ AdmonitionDirectiveDescriptor] }),
 *  ]} />
 * ```
 * @group Directive
 */
export const AdmonitionDirectiveDescriptor: DirectiveDescriptor = {
  name: 'admonition',
  attributes: [],
  hasChildren: true,
  testNode(node) {
    return ADMONITION_TYPES.some((type) => type === node.name)
  },
  Editor({ mdastNode }) {
    const {
      config: { theme }
    } = useNestedEditorContext()
    const kind = ADMONITION_TYPES.find((type) => type === mdastNode.name)
    return (
      <div className={kind && theme.admonition?.[kind]}>
        <NestedLexicalEditor<ContainerDirective>
          block
          getContent={(node) => node.children}
          getUpdatedMdastNode={(node, children: any) => ({ ...node, children })}
        />
      </div>
    )
  }
}

nestedMarkdownEditors.add(AdmonitionDirectiveDescriptor.Editor)
