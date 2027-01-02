import { markdown as markdownLanguageSupport } from '@codemirror/lang-markdown'
import { EditorState, Extension, Prec } from '@codemirror/state'
import { EditorView, lineNumbers } from '@codemirror/view'
import { basicLight } from 'cm6-theme-basic-light'
import { basicSetup } from 'codemirror'
import React from 'react'
import { cmExtensions$, getSourceEditorConfig, sourceEditorView$ } from '.'
import { markdownSourceEditorValue$, onBlur$, readOnly$, type Translation, useTranslation } from '../core'
import { useCellValues, usePublisher, useRealm } from '@mdxeditor/gurx'
import { maxLengthExtension } from './maxLengthExtension'

export const COMMON_STATE_CONFIG_EXTENSIONS: Extension[] = [
  basicSetup,
  basicLight,
  markdownLanguageSupport(),
  lineNumbers(),
  EditorView.lineWrapping
]

export function editorLabel(t: Translation, version: 'source' | 'original') {
  const label = version === 'original' ? t('contentArea.original', 'Original Markdown') : t('contentArea.source', 'Markdown source')
  return Prec.lowest(EditorView.contentAttributes.of({ 'aria-label': label }))
}

export const SourceEditor = () => {
  const realm = useRealm()
  const t = useTranslation()
  const [readOnly, cmExtensions] = useCellValues(readOnly$, cmExtensions$)
  const updateMarkdown = usePublisher(markdownSourceEditorValue$)
  const triggerOnBlur = usePublisher(onBlur$)
  const editorViewRef = React.useRef<EditorView | null>(null)

  const ref = React.useCallback(
    (el: HTMLDivElement | null) => {
      if (el !== null) {
        const extensions = [
          ...maxLengthExtension(realm, updateMarkdown),
          // custom extensions should come first so that you can override the default extensions
          ...cmExtensions,
          ...COMMON_STATE_CONFIG_EXTENSIONS,
          editorLabel(t, 'source'),
          EditorView.focusChangeEffect.of((_, focused) => {
            if (!focused) {
              triggerOnBlur(new FocusEvent('blur'))
            }
            return null
          })
        ]
        if (readOnly) {
          extensions.push(EditorState.readOnly.of(true))
        }
        const { extensions: pendingHistory = [], ...stateConfig } = getSourceEditorConfig(realm)
        el.innerHTML = ''
        editorViewRef.current = new EditorView({
          parent: el,
          state: EditorState.create({ ...stateConfig, extensions: [...extensions, pendingHistory] })
        })
        realm.pub(sourceEditorView$, { view: editorViewRef.current, mode: 'source' })
      } else {
        if (realm.getValue(sourceEditorView$)?.view === editorViewRef.current) realm.pub(sourceEditorView$, null)
        editorViewRef.current?.destroy()
        editorViewRef.current = null
      }
    },
    [readOnly, updateMarkdown, cmExtensions, triggerOnBlur, realm, t]
  )

  return <div ref={ref} className="cm-sourceView mdxeditor-source-editor" />
}
