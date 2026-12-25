import { useCellValues } from '@mdxeditor/gurx'
import React from 'react'
import styles from '../../styles/ui.module.css'
import { CodeBlockEditorProps } from '../codeblock'
import { useCodeBlockEditorContext } from '../codeblock/CodeBlockNode'
import { iconComponentFor$, readOnly$, useTranslation } from '../core'

import { languages } from '@codemirror/language-data'
import { EditorState, Extension, Prec } from '@codemirror/state'
import { EditorView, lineNumbers, keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { basicLight } from 'cm6-theme-basic-light'
import { basicSetup } from 'codemirror'
import { $setSelection } from 'lexical'
import {
  EMPTY_VALUE,
  codeBlockLanguages$,
  codeMirrorAutoLoadLanguageSupport$,
  codeMirrorExtensions$,
  getCodeBlockLanguageSelectData
} from '.'
import { useCodeMirrorRef } from './useCodeMirrorRef'
import { Select } from '../toolbar/primitives/select'

export const COMMON_STATE_CONFIG_EXTENSIONS: Extension[] = []

export const CodeMirrorEditor = ({ language, nodeKey, code, focusEmitter }: CodeBlockEditorProps) => {
  const t = useTranslation()
  const { parentEditor, lexicalNode } = useCodeBlockEditorContext()
  const [readOnly, codeMirrorExtensions, autoLoadLanguageSupport, iconComponentFor, codeBlockLanguages] = useCellValues(
    readOnly$,
    codeMirrorExtensions$,
    codeMirrorAutoLoadLanguageSupport$,
    iconComponentFor$,
    codeBlockLanguages$
  )

  const { codeMirrorRef, onFocusHandler, onKeyDownHandler } = useCodeMirrorRef(nodeKey, focusEmitter)
  const focusHandler = React.useRef(onFocusHandler)
  focusHandler.current = onFocusHandler
  const { setCode } = useCodeBlockEditorContext()
  const editorViewRef = React.useRef<EditorView | null>(null)
  const elRef = React.useRef<HTMLDivElement | null>(null)

  const { value: selectValue, items: selectItems } = React.useMemo(
    () => getCodeBlockLanguageSelectData(codeBlockLanguages, language),
    [codeBlockLanguages, language]
  )

  const setCodeRef = React.useRef(setCode)
  setCodeRef.current = setCode
  codeMirrorRef.current = {
    getCodemirror: () => editorViewRef.current
  }

  React.useEffect(() => {
    const el = elRef.current!
    let disposed = false
    void (async () => {
      const extensions = [
        ...codeMirrorExtensions,
        basicSetup,
        basicLight,
        lineNumbers(),
        keymap.of([indentWithTab]),
        EditorView.lineWrapping,
        EditorView.updateListener.of(({ state }) => {
          setCodeRef.current(state.doc.toString())
        }),
        EditorView.domEventHandlers({
          focus: () => {
            focusHandler.current()
            parentEditor.update(() => {
              $setSelection(null)
            })
          }
        })
      ]
      if (readOnly) {
        extensions.push(EditorState.readOnly.of(true))
      }
      if (language !== '') {
        const canonical = codeBlockLanguages.keyMap[language] ?? language
        const providedSupport = codeBlockLanguages.supportMap[canonical]
        if (providedSupport) {
          extensions.push(providedSupport.extension)
        } else if (autoLoadLanguageSupport) {
          const languageData = languages.find((l) => {
            return l.name === language || l.alias.includes(language) || l.extensions.includes(language)
          })
          if (languageData) {
            try {
              const languageSupport = await languageData.load()
              extensions.push(languageSupport.extension)
            } catch (_e) {
              console.warn('failed to load language support for', language)
            }
          }
        }
      }
      // Loading language support can outlive this effect (unmount, language, or
      // read-only changes). Do not replace a newer view or create an orphaned one.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- cleanup may run while awaiting the language loader
      if (disposed) {
        return
      }
      extensions.push(Prec.lowest(EditorView.contentAttributes.of({ 'aria-label': t('codeBlock.editor', 'Code block') })))
      el.innerHTML = ''
      editorViewRef.current = new EditorView({
        parent: el,
        state: EditorState.create({ doc: code, extensions })
      })

      editorViewRef.current.contentDOM.addEventListener('keydown', onKeyDownHandler)
      el.addEventListener('keydown', stopPropagationHandler)
    })()
    return () => {
      disposed = true
      editorViewRef.current?.contentDOM.removeEventListener('keydown', onKeyDownHandler)
      editorViewRef.current?.destroy()
      editorViewRef.current = null
      el.removeEventListener('keydown', stopPropagationHandler)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, language, ...codeMirrorExtensions])

  return (
    <div className={styles.codeMirrorWrapper}>
      <div className={styles.codeMirrorToolbar}>
        <Select
          disabled={readOnly}
          value={selectValue}
          onChange={(language) => {
            parentEditor.update(() => {
              lexicalNode.setLanguage(language === EMPTY_VALUE ? '' : language)
              setTimeout(() => {
                parentEditor.update(() => {
                  lexicalNode.getLatest().select()
                })
              })
            })
          }}
          triggerTitle={t('codeBlock.selectLanguage', 'Select code block language')}
          placeholder={t('codeBlock.inlineLanguage', 'Language')}
          items={selectItems}
        />
        <button
          className={styles.iconButton}
          type="button"
          disabled={readOnly}
          title={t('codeblock.delete', 'Delete code block')}
          onClick={(e) => {
            e.preventDefault()
            parentEditor.update(() => {
              lexicalNode.remove()
            })
          }}
        >
          {iconComponentFor('delete_small')}
        </button>
      </div>
      <div ref={elRef} />
    </div>
  )
}
function stopPropagationHandler(this: HTMLDivElement, ev: KeyboardEvent) {
  ev.stopPropagation()
}
