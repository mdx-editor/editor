import { nestedMarkdownEditors } from '../utils/nestedMarkdownEditors'
import React from 'react'
import { NestedLexicalEditor, useMdastNodeUpdater } from '../plugins/core/NestedLexicalEditor'
import { PropertyPopover } from '../plugins/core/PropertyPopover'
import styles from '../styles/ui.module.css'
import { DirectiveEditorProps } from '../plugins/directives'
import { Directives } from 'mdast-util-directive'

/**
 * A generic editor that can be used as an universal UI for any directive.
 * Allows editing of the directive content and properties.
 * Use this editor for the {@link DirectiveDescriptor} Editor option.
 * @group Directive
 */
export const GenericDirectiveEditor: React.FC<DirectiveEditorProps> = ({ mdastNode, descriptor }) => {
  const updateMdastNode = useMdastNodeUpdater()

  const properties = React.useMemo(() => {
    return descriptor.attributes.reduce<Record<string, string>>((acc, attributeName) => {
      acc[attributeName] = mdastNode.attributes?.[attributeName] ?? ''
      return acc
    }, {})
  }, [mdastNode, descriptor])

  const onChange = React.useCallback(
    (values: Record<string, string>) => {
      updateMdastNode({ attributes: Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '')) })
    },
    [updateMdastNode]
  )

  return (
    <div className={mdastNode.type === 'textDirective' ? styles.inlineEditor : styles.blockEditor}>
      {descriptor.attributes.length == 0 && descriptor.hasChildren && mdastNode.type !== 'textDirective' ? (
        <span className={styles.genericComponentName}>{mdastNode.name}</span>
      ) : null}

      {descriptor.attributes.length > 0 ? (
        <PropertyPopover properties={properties} title={mdastNode.name || ''} onChange={onChange} />
      ) : null}
      {descriptor.hasChildren ? (
        <NestedLexicalEditor<Directives>
          block={mdastNode.type === 'containerDirective'}
          getContent={(node) => node.children}
          getUpdatedMdastNode={(node, children: any) => {
            // oxlint-disable-next-line typescript/no-unsafe-assignment
            return { ...node, children }
          }}
        />
      ) : (
        <span className={styles.genericComponentName}>{mdastNode.name}</span>
      )}
    </div>
  )
}

nestedMarkdownEditors.add(GenericDirectiveEditor)
