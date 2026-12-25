import { useCellValues } from '@mdxeditor/gurx'
import React from 'react'
import styles from '../../styles/ui.module.css'
import { CodeBlockEditorProps } from '../codeblock'
import { useCodeBlockEditorContext } from '../codeblock/CodeBlockNode'
import { iconComponentFor$, readOnly$, useTranslation } from '../core'

import { languages } from '@codemirror/language-data'
import { Annotation, Compartment, EditorState, Extension, Prec, Transaction } from '@codemirror/state'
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
import { changeCodeBlockLanguage, removeCodeBlock } from './codeBlockActions'
import { useCodeMirrorRef } from './useCodeMirrorRef'
import { Select } from '../toolbar/primitives/select'

export const COMMON_STATE_CONFIG_EXTENSIONS: Extension[] = []

const customExtensions = new Compartment()
const fromLexical = Annotation.define<boolean>()

export const CodeMirrorEditor = ({ language, nodeKey, code, focusEmitter }: CodeBlockEditorProps) => {
  const t = useTranslation()
  const { parentEditor, setCode } = useCodeBlockEditorContext()
  const [readOnly, codeMirrorExtensions, autoLoadLanguageSupport, iconComponentFor, codeBlockLanguages] = useCellValues(
    readOnly$,
    codeMirrorExtensions$,
    codeMirrorAutoLoadLanguageSupport$,
    iconComponentFor$,
    codeBlockLanguages$
  )

  const { editorViewRef, bindView, boundaryKeys } = useCodeMirrorRef(nodeKey, focusEmitter)
  const canonical = codeBlockLanguages.keyMap[language] ?? language
  const providedSupport = codeBlockLanguages.supportMap[canonical]?.extension
  const latestExtensions = React.useRef(codeMirrorExtensions)
  const elRef = React.useRef<HTMLDivElement | null>(null)

  const { value: selectValue, items: selectItems } = React.useMemo(
    () => getCodeBlockLanguageSelectData(codeBlockLanguages, language),
    [codeBlockLanguages, language]
  )

  const setCodeRef = React.useRef(setCode)
  const latestCode = React.useRef(code)
  React.useLayoutEffect(() => {
    setCodeRef.current = setCode
  }, [setCode])

  React.useLayoutEffect(() => {
    const previous = latestExtensions.current
    latestExtensions.current = codeMirrorExtensions
    if (previous.length === codeMirrorExtensions.length && previous.every((extension, index) => extension === codeMirrorExtensions[index]))
      return
    editorViewRef.current?.dispatch({ effects: customExtensions.reconfigure(codeMirrorExtensions) })
  }, [codeMirrorExtensions, editorViewRef])

  React.useLayoutEffect(() => {
    // Undo and redo can replace the Lexical node while this view stays mounted.
    latestCode.current = code
    const view = editorViewRef.current
    if (view && view.state.doc.toString() !== code) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: code },
        annotations: [fromLexical.of(true), Transaction.addToHistory.of(false)],
        filter: false
      })
    }
  }, [code, editorViewRef])

  React.useEffect(() => {
    const el = elRef.current!
    let disposed = false
    let unbind: (() => void) | undefined
    void (async () => {
      const extensions = [
        basicSetup,
        boundaryKeys,
        basicLight,
        lineNumbers(),
        keymap.of([indentWithTab]),
        EditorView.lineWrapping,
        EditorView.updateListener.of(({ state, docChanged, transactions }) => {
          if (docChanged && !transactions.some((transaction) => transaction.annotation(fromLexical))) {
            setCodeRef.current(state.doc.toString())
          }
        }),
        EditorView.domEventHandlers({
          focus: () => {
            parentEditor.update(() => {
              $setSelection(null)
            })
          }
        })
      ]

      if (language !== '') {
        if (providedSupport) {
          extensions.push(providedSupport)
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
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- cleanup may run while awaiting the language loader
      if (disposed) {
        return
      }
      extensions.push(Prec.lowest(EditorView.contentAttributes.of({ 'aria-label': t('codeBlock.editor', 'Code block') })))
      el.innerHTML = ''
      extensions.unshift(customExtensions.of(latestExtensions.current))
      if (readOnly) extensions.unshift(Prec.highest(EditorState.readOnly.of(true)))
      const view = new EditorView({
        parent: el,
        state: EditorState.create({ doc: latestCode.current, extensions })
      })

      unbind = bindView(view)
      el.addEventListener('keydown', stopPropagationHandler)
    })()
    return () => {
      disposed = true
      unbind?.()
      el.removeEventListener('keydown', stopPropagationHandler)
    }
  }, [readOnly, language, providedSupport, autoLoadLanguageSupport, t, parentEditor, bindView, boundaryKeys])

  return (
    <div className={styles.codeMirrorWrapper}>
      <div className={styles.codeMirrorToolbar}>
        <Select
          disabled={readOnly}
          value={selectValue}
          onChange={(nextLanguage) => {
            changeCodeBlockLanguage(parentEditor, nodeKey, nextLanguage === EMPTY_VALUE ? '' : nextLanguage)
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
            removeCodeBlock(parentEditor, nodeKey)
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
