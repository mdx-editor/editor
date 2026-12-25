import { removeCodeBlock } from './codeBlockActions'
import { EditorView, keymap } from '@codemirror/view'
import { $createParagraphNode, $getNodeByKey } from 'lexical'
import React from 'react'
import { VoidEmitter } from '../../utils/voidEmitter'
import { useCodeBlockEditorContext } from '../codeblock/CodeBlockNode'
import { publishFocus } from '../core/editorFocus'
import { editorInFocus$ } from '../core'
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

  const onFocusHandler = React.useCallback(() => {
    const rootNode = parentEditor.getEditorState().read(() => $getNodeByKey(nodeKey))
    if (!rootNode) return
    publishFocus(realm, parentEditor, { editorType: 'codeblock', rootNode, editorRef })
  }, [nodeKey, parentEditor, realm, editorRef])

  // CodeMirror prevents the default arrow action even when it cannot move.
  // Run after its normal keybindings so autocomplete and cursor movement win.
  const boundaryKeys = React.useMemo(() => {
    let previous: 'up' | 'down' | null = null
    function escape(view: EditorView, direction: 'up' | 'down') {
      const cursor = view.state.selection.main
      const down = direction === 'down'
      if (!parentEditor.isEditable() || view.state.readOnly || !cursor.empty || cursor.head !== (down ? view.state.doc.length : 0))
        return false
      if (previous !== direction) {
        previous = direction
        return true
      }
      previous = null
      parentEditor.update(() => {
        const node = $getNodeByKey(nodeKey)
        if (!node) return
        if (down) {
          if (!node.getNextSibling()) node.insertAfter($createParagraphNode())
          view.contentDOM.blur()
          node.selectNext()
        } else if (node.getPreviousSibling()) {
          view.contentDOM.blur()
          node.selectPrevious()
        }
      })
      return true
    }
    return [
      EditorView.updateListener.of((update) => {
        if (update.selectionSet || update.docChanged || update.focusChanged) previous = null
      }),
      keymap.of([
        {
          // Include modified deletion keys after CodeMirror has tried its own commands.
          any(view, event) {
            if (event.key !== 'Backspace' && event.key !== 'Delete') return false
            if (!parentEditor.isEditable() || view.state.readOnly || view.state.doc.length !== 0) return false
            event.stopPropagation()
            view.contentDOM.blur()
            removeCodeBlock(parentEditor, nodeKey, event.key === 'Backspace' ? 'previous' : 'next')
            return true
          }
        },
        { key: 'ArrowDown', run: (view) => escape(view, 'down') },
        { key: 'ArrowUp', run: (view) => escape(view, 'up') }
      ])
    ]
  }, [nodeKey, parentEditor])

  const bindView = React.useCallback(
    (view: EditorView) => {
      editorViewRef.current = view
      view.contentDOM.addEventListener('focus', onFocusHandler)
      return () => {
        view.contentDOM.removeEventListener('focus', onFocusHandler)
        editorViewRef.current = null
        view.destroy()
      }
    },
    [onFocusHandler]
  )

  React.useLayoutEffect(() => {
    focusEmitter.subscribe(() => {
      editorViewRef.current?.focus()
    })
    return () => {
      focusEmitter.subscribe(() => undefined)
    }
  }, [focusEmitter])

  React.useEffect(
    () => () => {
      if (realm.getValue(editorInFocus$)?.editorRef === editorRef) setEditorInFocus(null)
    },
    [editorRef, realm, setEditorInFocus]
  )

  return { editorViewRef, bindView, boundaryKeys }
}
