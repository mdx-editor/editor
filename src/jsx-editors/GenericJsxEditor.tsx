import { nestedMarkdownEditors } from '../utils/nestedMarkdownEditors'
import {
  MdxJsxAttribute,
  MdxJsxAttributeValueExpression,
  MdxJsxExpressionAttribute,
  MdxJsxFlowElement,
  MdxJsxTextElement
} from 'mdast-util-mdx-jsx'
import React from 'react'
import { NestedLexicalEditor, useMdastNodeUpdater } from '../plugins/core/NestedLexicalEditor'
import { PropertyPopover } from '../plugins/core/PropertyPopover'
import styles from '../styles/ui.module.css'
import { JsxEditorProps } from '../plugins/jsx'

const isExpressionValue = (value: string | MdxJsxAttributeValueExpression | null | undefined): value is MdxJsxAttributeValueExpression => {
  if (value !== null && typeof value === 'object' && 'type' in value && 'value' in value && typeof value.value === 'string') {
    return true
  }

  return false
}

const isStringValue = (value: string | MdxJsxAttributeValueExpression | null | undefined): value is string => typeof value === 'string'

const isMdxJsxAttribute = (value: MdxJsxAttribute | MdxJsxExpressionAttribute): value is MdxJsxAttribute => {
  if (value.type === 'mdxJsxAttribute' && typeof value.name === 'string') {
    return true
  }

  return false
}

/**
 * A component capable of editing JSX properties
 */
type PropertyEditorType = typeof PropertyPopover

/**
 * Properties for the Generic Jsx Editor
 */
export interface GenericJsxEditorProps extends JsxEditorProps {
  /**
   * A custom property editor component {@link PropertyEditorType}
   */
  PropertyEditor?: PropertyEditorType
}

/**
 * A generic editor that can be used as an universal UI for any JSX element.
 * Allows editing of the element content and properties.
 * Use this editor for the {@link JsxComponentDescriptor} Editor option.
 * @group JSX
 */
export const GenericJsxEditor: React.FC<GenericJsxEditorProps> = ({ mdastNode, descriptor, PropertyEditor }) => {
  const updateMdastNode = useMdastNodeUpdater()

  const namedAttributes = React.useMemo(() => {
    const byName = new Map<string, MdxJsxAttribute>()
    for (const attr of mdastNode.attributes) {
      if (isMdxJsxAttribute(attr)) byName.set(attr.name, attr)
    }
    return byName
  }, [mdastNode.attributes])

  const properties = React.useMemo(
    () =>
      descriptor.props.reduce<Record<string, string>>((acc, { name }) => {
        const attribute = namedAttributes.get(name)

        if (attribute) {
          if (isExpressionValue(attribute.value)) {
            acc[name] = attribute.value.value
            return acc
          }

          if (isStringValue(attribute.value)) {
            acc[name] = attribute.value
            return acc
          }
        }

        acc[name] = ''
        return acc
      }, {}),
    [namedAttributes, descriptor]
  )

  const onChange = React.useCallback(
    (values: Record<string, string>) => {
      // Keep spreads in place because their order determines which property wins.
      const changes = new Map<string, MdxJsxAttribute | null>()
      for (const [name, value] of Object.entries(values)) {
        if (value === properties[name]) continue
        if (value === '') {
          changes.set(name, null)
          continue
        }
        const property = descriptor.props.find((prop) => prop.name === name)
        changes.set(name, {
          type: 'mdxJsxAttribute',
          name,
          value: property?.type === 'expression' ? { type: 'mdxJsxAttributeValueExpression', value } : value
        })
      }
      if (!changes.size) return

      const attributes: typeof mdastNode.attributes = []
      for (const attr of mdastNode.attributes) {
        if (!isMdxJsxAttribute(attr) || !changes.has(attr.name)) {
          attributes.push(attr)
        } else if (namedAttributes.get(attr.name) === attr) {
          // Replacing only the last occurrence would expose an older value after deletion.
          const replacement = changes.get(attr.name)
          if (replacement) attributes.push(replacement)
          changes.delete(attr.name)
        }
      }
      for (const added of changes.values()) {
        if (added) attributes.push(added)
      }
      updateMdastNode({ attributes })
    },
    [mdastNode.attributes, namedAttributes, properties, updateMdastNode, descriptor]
  )

  const PropertyEditorComponent = PropertyEditor ?? PropertyPopover

  const shouldRenderComponentName = descriptor.props.length == 0 && descriptor.hasChildren && descriptor.kind === 'flow'

  return (
    <div className={descriptor.kind === 'text' ? styles.inlineEditor : styles.blockEditor}>
      {shouldRenderComponentName ? <span className={styles.genericComponentName}>{mdastNode.name ?? 'Fragment'}</span> : null}

      {descriptor.props.length > 0 ? (
        <PropertyEditorComponent properties={properties} title={mdastNode.name ?? ''} onChange={onChange} />
      ) : null}

      {descriptor.hasChildren ? (
        <NestedLexicalEditor<MdxJsxTextElement | MdxJsxFlowElement>
          block={mdastNode.type === 'mdxJsxFlowElement'}
          getContent={(node) => node.children}
          getUpdatedMdastNode={(node, children) => {
            // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The node kind above selects flow or inline export for these children.
            return { ...node, children } as typeof node
          }}
        />
      ) : (
        <span className={styles.genericComponentName}>{mdastNode.name}</span>
      )}
    </div>
  )
}

nestedMarkdownEditors.add(GenericJsxEditor)
