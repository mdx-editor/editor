import { removeCodeBlock } from './codeBlockActions'
import { EditorView } from '@codemirror/view'
import { $createParagraphNode, $getNodeByKey } from 'lexical'
import React from 'react'
import { VoidEmitter } from '../../utils/voidEmitter'
import { useCodeBlockEditorContext } from '../codeblock/CodeBlockNode'
import { activeEditor$, editorInFocus$ } from '../core'
import { useRealm, usePublisher } from '@mdxeditor/gurx'

export interface CodeMirrorRef {
  getCodemirror(): EditorView | null
}

export function useCodeMirrorRef(nodeKey: string, focusEmitter: VoidEmitter) {
  const realm = useRealm()
  const setEditorInFocus = usePublisher(editorInFocus$)
  const { parentEditor } = useCodeBlockEditorContext()
  const editorViewRef = React.useRef<EditorView | null>(null)
  const editorRef = React.useMemo<CodeMirrorRef>(() => ({ getCodemirror: () => editorViewRef.current }), [])

  // These flags allow the user to escape the editor with arrows. They are set
  // when the cursor is at the top or bottom and cleared after the second arrow.
  const atBottom = React.useRef(false)
  const atTop = React.useRef(false)

  const onFocusHandler = React.useCallback(() => {
    const rootNode = parentEditor.getEditorState().read(() => $getNodeByKey(nodeKey))
    if (!rootNode) return
    realm.pub(activeEditor$, parentEditor)
    setEditorInFocus({ editorType: 'codeblock', rootNode, editorRef })
  }, [nodeKey, parentEditor, realm, editorRef, setEditorInFocus])

  const onKeyDownHandler = React.useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || !parentEditor.isEditable() || editorViewRef.current?.state.readOnly) return
      if (e.key === 'ArrowDown') {
        const state = editorViewRef.current?.state
        if (state) {
          const docLength = state.doc.length
          const selectionEnd = state.selection.ranges[0].to

          if (docLength === selectionEnd) {
            if (!atBottom.current) {
              atBottom.current = true
            } else {
              parentEditor.update(() => {
                const node = $getNodeByKey(nodeKey)
                if (!node) return
                const nextSibling = node.getNextSibling()
                if (nextSibling) {
                  editorViewRef.current?.contentDOM.blur()
                  node.selectNext()
                } else {
                  node.insertAfter($createParagraphNode())
                }
              })
              atBottom.current = false
            }
          }
        }
      } else if (e.key === 'ArrowUp') {
        const state = editorViewRef.current?.state
        if (state) {
          const selectionStart = state.selection.ranges[0].from

          if (selectionStart === 0) {
            if (!atTop.current) {
              atTop.current = true
            } else {
              parentEditor.update(() => {
                const node = $getNodeByKey(nodeKey)
                if (!node) return
                const previousSibling = node.getPreviousSibling()
                if (previousSibling) {
                  editorViewRef.current?.contentDOM.blur()
                  node.selectPrevious()
                }
              })
              atTop.current = false
            }
          }
        }
      } else if (e.key === 'Enter') {
        e.stopPropagation()
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        if (editorViewRef.current?.state.doc.length === 0) removeCodeBlock(parentEditor, nodeKey)
      }
    },
    [parentEditor, nodeKey]
  )

  const bindView = React.useCallback(
    (view: EditorView) => {
      editorViewRef.current = view
      atBottom.current = atTop.current = false
      view.contentDOM.addEventListener('focus', onFocusHandler)
      view.contentDOM.addEventListener('keydown', onKeyDownHandler)
      return () => {
        view.contentDOM.removeEventListener('focus', onFocusHandler)
        view.contentDOM.removeEventListener('keydown', onKeyDownHandler)
        editorViewRef.current = null
        view.destroy()
      }
    },
    [onFocusHandler, onKeyDownHandler]
  )

  React.useEffect(() => {
    focusEmitter.subscribe(() => {
      editorViewRef.current?.focus()
      onFocusHandler()
    })
    return () => {
      focusEmitter.subscribe(() => undefined)
    }
  }, [focusEmitter, onFocusHandler])

  React.useEffect(
    () => () => {
      if (realm.getValue(editorInFocus$)?.editorRef === editorRef) setEditorInFocus(null)
    },
    [editorRef, realm, setEditorInFocus]
  )

  return { editorViewRef, bindView }
}
