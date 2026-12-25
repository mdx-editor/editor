import { useCellValues } from '@mdxeditor/gurx'
import React from 'react'
import { changeCodeBlockLanguage } from '../../codemirror/codeBlockActions'
import styles from '../../../styles/ui.module.css'
import { $isCodeBlockNode } from '../../codeblock/CodeBlockNode'
import { EMPTY_VALUE, codeBlockLanguages$, getCodeBlockLanguageSelectData } from '../../codemirror'
import { activeEditor$, editorInFocus$, useTranslation } from '../../core'
import { Select } from '.././primitives/select'

/**
 * A component that allows the user to change the code block language of the current selection.
 * For this component to work, you must enable the `codeMirrorPlugin` for the editor.
 * See {@link ConditionalContents} for an example on how to display the dropdown only when a code block is in focus.
 * @group Toolbar Components
 */
export const ChangeCodeMirrorLanguage = () => {
  const [editorInFocus, theEditor, codeBlockLanguages] = useCellValues(editorInFocus$, activeEditor$, codeBlockLanguages$)
  const codeBlockNode = editorInFocus?.rootNode
  const t = useTranslation()

  if (!$isCodeBlockNode(codeBlockNode)) {
    return null
  }

  const rawLanguage = codeBlockNode.getLanguage()
  const { value: currentLanguage, items } = getCodeBlockLanguageSelectData(codeBlockLanguages, rawLanguage)
  return (
    <div className={styles.selectWithLabel}>
      <label>{t('codeBlock.language', 'Code block language')}</label>
      <Select
        value={currentLanguage || EMPTY_VALUE}
        onChange={(language) => {
          if (theEditor) changeCodeBlockLanguage(theEditor, codeBlockNode.getKey(), language === EMPTY_VALUE ? '' : language)
        }}
        triggerTitle={t('codeBlock.selectLanguage', 'Select code block language')}
        placeholder={t('codeBlock.language', 'Code block language')}
        items={items}
      />
    </div>
  )
}
