import { useCallback, useLayoutEffect, useRef } from 'react'
import { mergeRegister } from '@lexical/utils'
import { NodeRef, Realm } from '@mdxeditor/gurx'
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  FOCUS_COMMAND,
  getActiveElement,
  getDOMSelection,
  getNearestEditorFromDOMNode,
  isDOMNode,
  isHTMLElement,
  LexicalEditor,
  LexicalNode,
  SKIP_DOM_SELECTION_TAG
} from 'lexical'
import {
  activeEditor$,
  currentFormat$,
  currentSelection$,
  EditorInFocus,
  editorInFocus$,
  editorWrapperElementRef$,
  popupContainer$,
  inFocus$,
  NESTED_EDITOR_UPDATED_COMMAND,
  rootEditor$
} from '.'
import { isPartOftheEditorUI } from '../../utils/isPartOftheEditorUI'

// A click in another paragraph can move the selection without changing the active element.
export function captureFocus(editor: LexicalEditor) {
  const root = editor.getRootElement()
  const active = root?.ownerDocument.activeElement
  const selection = editor.getEditorState().read($getSelection)
  return () => {
    if (!root?.isConnected || !editor.isEditable() || root.ownerDocument.activeElement !== active) return false
    const current = editor.getEditorState().read($getSelection)
    return selection === null ? current === null : selection.is(current)
  }
}

// Commands act on the selection. Before the editor has had focus there is none, and focus() places the caret at the end of the document.
export function runWithSelection(editor: LexicalEditor | null, run: (editor: LexicalEditor) => void) {
  if (!editor) return
  if (editor.isEditable() && editor.getEditorState().read($getSelection) === null) {
    editor.focus(
      () => {
        run(editor)
      },
      { defaultSelection: 'rootEnd' }
    )
  } else {
    run(editor)
  }
}

/**
 * A nested editor saves on blur, but not when focus moves to the toolbar or a dialog: their actions still target it,
 * and saving would add an Undo step in the middle of one. It gets no other blur if the user then goes elsewhere, so save at that point.
 */
export function useDeferredEditorSave(realm: Realm, editor: LexicalEditor | null) {
  const cancel = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => cancel.current?.(), [])

  return useCallback(
    (target: HTMLElement | null) => {
      const root = realm.getValue(rootEditor$)?.getRootElement()
      if (!editor || !root) return false
      const { ownerDocument } = root
      const wrapper = realm.getValue(editorWrapperElementRef$)?.current
      const ownsUI = (element: HTMLElement | null) => {
        if (!element || !isPartOftheEditorUI(element, root)) return false
        // Custom portals can carry UI markers outside both built-in containers.
        const owner = element.closest('.mdxeditor, .mdxeditor-popup-container')
        return !owner || owner === wrapper || owner === realm.getValue(popupContainer$)
      }
      cancel.current?.()
      if (!ownsUI(target)) return false
      const onMove = (event: Event) => {
        const next = event.composedPath()[0]
        const element = isHTMLElement(next) ? next : isDOMNode(next) ? next.parentElement : null
        if (!element || ownsUI(element)) return
        cancel.current?.()
        if (getNearestEditorFromDOMNode(element) !== editor) editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
      }
      // Capture runs before the next editor becomes active.
      ownerDocument.addEventListener('pointerdown', onMove, true)
      ownerDocument.addEventListener('focus', onMove, true)
      cancel.current = () => {
        ownerDocument.removeEventListener('pointerdown', onMove, true)
        ownerDocument.removeEventListener('focus', onMove, true)
        cancel.current = null
      }
      return true
    },
    [editor, realm]
  )
}

// A consumer exception must not abort Lexical's commit or prevent later update listeners from saving Markdown.
function publish<T>(realm: Realm, cell: NodeRef<T>, value: T) {
  try {
    realm.pub(cell, value)
  } catch (error) {
    if (typeof reportError === 'function') reportError(error)
    else
      queueMicrotask(() => {
        throw error
      })
  }
}

export function publishFocus(realm: Realm, editor: LexicalEditor, focus: EditorInFocus | null, focused = true) {
  // Publish independently so a throwing subscriber cannot suppress the other cells.
  publish(realm, activeEditor$, editor)
  if (focused) publish(realm, inFocus$, true)
  publish(realm, editorInFocus$, focus)
}

export function registerEditorFocus(realm: Realm, editor: LexicalEditor, nestedNode?: LexicalNode) {
  function activate(focused = true) {
    const node = nestedNode ?? (editor === realm.getValue(rootEditor$) ? $getRoot() : null)
    publishFocus(realm, editor, node ? { editorType: 'lexical', rootNode: node, editorRef: editor } : null, focused)
  }

  return mergeRegister(
    editor.registerCommand(
      FOCUS_COMMAND,
      (_, source) => {
        if (source === editor) activate()
        else if (editor === realm.getValue(rootEditor$) && realm.getValue(activeEditor$) !== source) {
          // A plugin can host a Lexical child without MDXEditor's nested editor component.
          publishFocus(realm, source, null)
        }
        return false
      },
      COMMAND_PRIORITY_CRITICAL
    ),
    editor.registerCommand(
      CLICK_COMMAND,
      ({ target }) => {
        // A click in the padding around a nested editor makes Firefox put the caret in that editor but focus this one.
        // Typing then changes the text on screen, and the nested editor never saves it.
        const root = editor.getRootElement()
        if (!root || getActiveElement(root) !== root) return false
        const caret = getDOMSelection(root.ownerDocument.defaultView)?.anchorNode ?? null
        const nestedRoot = getNearestEditorFromDOMNode(caret)?.getRootElement()
        if (!nestedRoot || nestedRoot === root || !isHTMLElement(target)) return false
        // The caret can also be left over from before a click on an image, or before dragging its resize handle.
        // Only a click inside the node that hosts the nested editor is a click beside its text.
        // An outer admonition can surround the decorator that owns the caret.
        const host = target.closest('[data-lexical-decorator]')
        if (host && root.contains(host) && target.contains(nestedRoot)) nestedRoot.focus({ preventScroll: true })
        return false
      },
      COMMAND_PRIORITY_CRITICAL
    ),
    editor.registerUpdateListener(({ editorState, tags }) => {
      // Selection commands now run before reconciliation, including on the editor losing focus.
      const root = editor.getRootElement()
      if (!root?.isConnected || tags.has(SKIP_DOM_SELECTION_TAG)) return
      const { activeElement, body } = root.ownerDocument
      // An imperative selection can reach the DOM before focus. Keep the toolbar target
      // without claiming focus after an outside blur.
      if (
        activeElement !== root &&
        (activeElement !== body || getNearestEditorFromDOMNode(root.ownerDocument.getSelection()?.anchorNode ?? null) !== editor)
      )
        return
      editor.read(editorState, () => {
        if (!$getSelection()) return
        const changed = realm.getValue(activeEditor$) !== editor
        activate(activeElement === root)
        // The active-editor listener was only just installed and will miss this commit.
        if (changed) $publishSelection(realm)
      })
    })
  )
}

export function registerSelectionUpdates(realm: Realm, editor: LexicalEditor) {
  return editor.registerUpdateListener(({ editorState }) => {
    if (realm.getValue(activeEditor$) !== editor) return
    editor.read(editorState, () => {
      $publishSelection(realm)
    })
  })
}

function $publishSelection(realm: Realm) {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return
  publish(realm, currentSelection$, selection)
  publish(realm, currentFormat$, selection.format)
}
