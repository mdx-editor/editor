import React from 'react'

import { cmExtensions$, diffMarkdown$, getSourceEditorConfig, readOnlyDiff$, sourceEditorView$ } from '.'
import { markdownSourceEditorValue$, onBlur$, readOnly$ } from '../core'

import { MergeView } from '@codemirror/merge'
import { Compartment, EditorState, type Extension, Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { COMMON_STATE_CONFIG_EXTENSIONS } from './SourceEditor'
import { useCellValue, useCellValues, usePublisher, useRealm } from '@mdxeditor/gurx'
import { maxLengthExtension } from './maxLengthExtension'

const readOnlyConfig = new Compartment()
const lockedExtension = Prec.highest(EditorState.readOnly.of(true))
const unlockedExtension: Extension = []

function setContent(view: EditorView | undefined, content: string) {
  if (view !== undefined) {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content } })
  }
}

export const DiffViewer: React.FC = () => {
  const realm = useRealm()
  const [readOnly, readOnlyDiff] = useCellValues(readOnly$, readOnlyDiff$)
  const isReadOnly = readOnly || readOnlyDiff
  const onUpdate = usePublisher(markdownSourceEditorValue$)
  const elRef = React.useRef<HTMLDivElement | null>(null)
  const cmMergeViewRef = React.useRef<MergeView | null>(null)
  const cmExtensions = useCellValue(cmExtensions$)
  const triggerOnBlur = usePublisher(onBlur$)

  React.useEffect(() => {
    return realm.sub(diffMarkdown$, (newDiffMarkdown) => {
      setContent(cmMergeViewRef.current?.a, newDiffMarkdown)
    })
  }, [realm])

  React.useEffect(() => {
    const locked = realm.getValue(readOnly$) || realm.getValue(readOnlyDiff$)
    const { extensions: pendingHistory = [], ...stateConfig } = getSourceEditorConfig(realm)
    cmMergeViewRef.current = new MergeView({
      revertControls: locked ? undefined : 'a-to-b',
      renderRevertControl: () => {
        const el = document.createElement('button')
        el.classList.add('cm-merge-revert')
        el.appendChild(document.createTextNode('\u2B95'))
        return el
      },
      parent: elRef.current!,
      orientation: 'a-b',
      gutter: true,
      a: {
        doc: realm.getValue(diffMarkdown$),
        extensions: [...cmExtensions, ...COMMON_STATE_CONFIG_EXTENSIONS, EditorState.readOnly.of(true)]
      },
      b: {
        ...stateConfig,
        extensions: [
          ...maxLengthExtension(realm),
          ...cmExtensions,
          ...COMMON_STATE_CONFIG_EXTENSIONS,
          readOnlyConfig.of(locked ? lockedExtension : unlockedExtension),
          pendingHistory,
          EditorView.updateListener.of(({ state }) => {
            const md = state.doc.toString()
            onUpdate(md)
          }),
          EditorView.focusChangeEffect.of((_, focused) => {
            if (!focused) {
              triggerOnBlur(new FocusEvent('blur'))
            }
            return null
          })
        ]
      }
    })
    realm.pub(sourceEditorView$, { view: cmMergeViewRef.current.b, mode: 'diff' })
    return () => {
      if (realm.getValue(sourceEditorView$)?.view === cmMergeViewRef.current?.b) realm.pub(sourceEditorView$, null)
      cmMergeViewRef.current?.destroy()
      cmMergeViewRef.current = null
    }
  }, [realm, onUpdate, cmExtensions, triggerOnBlur])

  React.useEffect(() => {
    const merge = cmMergeViewRef.current
    const extension = isReadOnly ? lockedExtension : unlockedExtension
    if (!merge || readOnlyConfig.get(merge.b.state) === extension) return
    merge.reconfigure({ revertControls: isReadOnly ? undefined : 'a-to-b' })
    merge.b.dispatch({ effects: readOnlyConfig.reconfigure(extension) })
  }, [isReadOnly])

  return <div ref={elRef} className="mdxeditor-diff-editor" />
}
