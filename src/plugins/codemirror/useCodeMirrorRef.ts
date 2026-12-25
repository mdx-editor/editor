import { EditorView } from '@codemirror/view'
import { $createParagraphNode, $getNodeByKey } from 'lexical'
import React from 'react'
import { VoidEmitter } from '../../utils/voidEmitter'
import { useCodeBlockEditorContext } from '../codeblock/CodeBlockNode'
import { publishFocus } from '../core/editorFocus'
import { useRealm } from '@mdxeditor/gurx'

export interface CodeMirrorRef {
  getCodemirror(): EditorView | null
}

export function useCodeMirrorRef(nodeKey: string, focusEmitter: VoidEmitter) {
  const realm = useRealm()
  const codeMirrorRef = React.useRef<CodeMirrorRef | null>(null)
  const { lexicalNode, parentEditor } = useCodeBlockEditorContext()

  // These flags allow the user to escape the editor with arrows. They are set
  // when the cursor is at the top or bottom and cleared after the second arrow.
  const atBottom = React.useRef(false)
  const atTop = React.useRef(false)

  const onFocusHandler = React.useCallback(() => {
    publishFocus(realm, parentEditor, {
      editorType: 'codeblock',
      rootNode: lexicalNode,
      editorRef: codeMirrorRef.current
    })
  }, [lexicalNode, parentEditor, realm])

  const onKeyDownHandler = React.useCallback(
    (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        const state = codeMirrorRef.current?.getCodemirror()?.state
        if (state) {
          const docLength = state.doc.length
          const selectionEnd = state.selection.ranges[0].to

          if (docLength === selectionEnd) {
            if (!atBottom.current) {
              atBottom.current = true
            } else {
              parentEditor.update(() => {
                const node = $getNodeByKey(nodeKey)!
                const nextSibling = node.getNextSibling()
                if (nextSibling) {
                  codeMirrorRef.current?.getCodemirror()?.contentDOM.blur()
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
        const state = codeMirrorRef.current?.getCodemirror()?.state
        if (state) {
          const selectionStart = state.selection.ranges[0].from

          if (selectionStart === 0) {
            if (!atTop.current) {
              atTop.current = true
            } else {
              parentEditor.update(() => {
                const node = $getNodeByKey(nodeKey)!
                const previousSibling = node.getPreviousSibling()
                if (previousSibling) {
                  codeMirrorRef.current?.getCodemirror()?.contentDOM.blur()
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
        const state = codeMirrorRef.current?.getCodemirror()?.state
        const docLength = state?.doc.length
        if (docLength === 0) {
          parentEditor.update(() => {
            const node = $getNodeByKey(nodeKey)!
            node.remove()
          })
        }
      }
    },
    [parentEditor, nodeKey]
  )

  React.useEffect(() => {
    focusEmitter.subscribe(() => {
      codeMirrorRef.current?.getCodemirror()?.focus()
    })
    return () => {
      focusEmitter.subscribe(() => undefined)
    }
  }, [focusEmitter])

  return { codeMirrorRef, onFocusHandler, onKeyDownHandler }
}
