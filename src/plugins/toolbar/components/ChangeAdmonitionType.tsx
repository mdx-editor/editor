import { $getNodeByKey, isLexicalEditor } from 'lexical'
import React from 'react'
import { NESTED_EDITOR_UPDATED_COMMAND, Translation, editorInFocus$, rootEditor$, useTranslation } from '../../core'
import { Select } from '.././primitives/select'
import { $isDirectiveNode } from '../../directives/DirectiveNode'
import { ADMONITION_TYPES, type AdmonitionKind } from '../../../directive-editors/AdmonitionDirectiveDescriptor'
import { useCellValues } from '@mdxeditor/gurx'

export function admonitionLabelsMap(t: Translation): Record<(typeof ADMONITION_TYPES)[number], string> {
  return {
    note: t('admonitions.note', 'Note'),
    tip: t('admonitions.tip', 'Tip'),
    danger: t('admonitions.danger', 'Danger'),
    info: t('admonitions.info', 'Info'),
    caution: t('admonitions.caution', 'Caution')
  } as const
}
/**
 * A component that allows the user to change the admonition type of the current selection.
 * For this component to work, you must pass the {@link AdmonitionDirectiveDescriptor} to the `directivesPlugin` `directiveDescriptors` parameter.
 * @group Toolbar Components
 */
export const ChangeAdmonitionType = () => {
  const [editorInFocus, rootEditor] = useCellValues(editorInFocus$, rootEditor$)
  const admonitionNode = editorInFocus?.rootNode
  const owner = isLexicalEditor(editorInFocus?.editorRef) ? editorInFocus.editorRef._parentEditor : rootEditor
  const t = useTranslation()

  if (!$isDirectiveNode(admonitionNode)) return null
  const kind = ADMONITION_TYPES.find((type) => type === admonitionNode.getMdastNode().name)
  if (!kind) return null
  const labels = admonitionLabelsMap(t)

  return (
    <Select<AdmonitionKind>
      value={kind}
      onChange={(name) => {
        owner?.update(
          () => {
            const current = $getNodeByKey(admonitionNode.getKey())
            if (!owner.isEditable() || !$isDirectiveNode(current) || current.getMdastNode().name !== kind) return
            current.setMdastNode({ ...current.getMdastNode(), name })
            setTimeout(() => {
              owner.update(() => {
                const updated = $getNodeByKey(admonitionNode.getKey())
                if ($isDirectiveNode(updated)) updated.select()
              })
            }, 80)
          },
          {
            onUpdate: () => {
              if (owner._parentEditor) owner.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
            }
          }
        )
      }}
      triggerTitle={t('admonitions.changeType', 'Select admonition type')}
      placeholder={t('admonitions.placeholder', 'Admonition type')}
      items={ADMONITION_TYPES.map((type) => ({ label: labels[type], value: type }))}
    />
  )
}
