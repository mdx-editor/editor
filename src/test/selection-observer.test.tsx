import { act, render } from '@testing-library/react'
import { createCommand, createEditor, $getRoot, type LexicalEditor, FOCUS_COMMAND, PASTE_COMMAND, COMMAND_PRIORITY_LOW } from 'lexical'
import React from 'react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { publishFocus } from '../plugins/core/editorFocus'
import { Realm } from '@mdxeditor/gurx'
import {
  activeEditor$,
  createActiveEditorSubscription$,
  currentFormat$,
  currentSelection$,
  editorInFocus$,
  inFocus$,
  imagePlugin,
  MDXEditor,
  type MDXEditorMethods,
  rootEditor$
} from '..'

afterEach(() => {
  vi.unstubAllGlobals()
})

it.each(['selection', 'format', 'focus', 'owner'])('keeps edits after a failing %s observer', (cell) => {
  const ref = React.createRef<MDXEditorMethods>()
  const onChange = vi.fn<(markdown: string, initial: boolean) => void>()
  const report = vi.fn()
  vi.stubGlobal('reportError', report)
  const failure = new Error('consumer failed')
  let editor!: LexicalEditor
  let armed = false
  let anchor = ''
  let format = 0
  const failOnce = () => {
    if (armed) {
      armed = false
      throw failure
    }
  }
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown="hello"
      onChange={onChange}
      plugins={[
        {
          postInit(r) {
            editor = r.getValue(rootEditor$)!
            r.sub(currentSelection$, (selection) => {
              anchor = selection?.anchor.getNode().getTextContent() ?? ''
              if (cell === 'selection') failOnce()
            })
            r.sub(currentFormat$, (next) => {
              format = next
              if (cell === 'format') failOnce()
            })
            if (cell === 'focus') r.sub(inFocus$, failOnce)
            if (cell === 'owner') r.sub(editorInFocus$, failOnce)
          }
        }
      ]}
    />
  )
  armed = true
  act(() => {
    editor.update(
      () => {
        const selection = $getRoot().selectEnd()
        selection.insertText(' world')
        if (cell === 'focus' || cell === 'owner') editor.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'))
        selection.toggleFormat('bold')
      },
      { discrete: true }
    )
  })
  expect(report).toHaveBeenCalledWith(failure)
  expect(anchor).toContain('world')
  expect(format).not.toBe(0)
  expect(container).toHaveTextContent('hello world')
  expect(ref.current!.getMarkdown()).toBe('hello world')
  expect(onChange.mock.calls.at(-1)?.[0]).toBe('hello world')
  act(() => {
    editor.update(
      () => {
        const selection = $getRoot().selectEnd()
        selection.setFormat(0)
        selection.insertText('!')
      },
      { discrete: true }
    )
  })
  expect(anchor).toContain('!')
  expect(ref.current!.getMarkdown()).toBe('hello world!')
})

it('rebinds commands when switching from a custom nested editor to CodeMirror despite a throwing active editor observer', () => {
  const report = vi.fn()
  vi.stubGlobal('reportError', report)
  let realm!: Realm
  const command = createCommand<undefined>()
  const handle = vi.fn(() => true)
  render(
    <MDXEditor
      markdown="root"
      plugins={[
        {
          postInit(r) {
            realm = r
            r.pub(createActiveEditorSubscription$, (editor) => editor.registerCommand(command, handle, COMMAND_PRIORITY_LOW))
          }
        }
      ]}
    />
  )
  const root = realm.getValue(rootEditor$)!
  const child = createEditor({ parentEditor: root })
  act(() => {
    child.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'))
  })
  expect(realm.getValue(activeEditor$)).toBe(child)
  expect(root.dispatchCommand(command, undefined)).toBe(false)
  const failure = new Error('ownership changed')
  const unsubscribe = realm.sub(activeEditor$, () => {
    throw failure
  })
  const focus = { editorType: 'codeblock', rootNode: null, editorRef: {} }
  act(() => {
    publishFocus(realm, root, focus)
  })
  unsubscribe()
  expect(report).toHaveBeenCalledWith(failure)
  expect(realm.getValue(editorInFocus$)).toBe(focus)
  expect(realm.getValue(activeEditor$)).toBe(root)
  expect(root.dispatchCommand(command, undefined)).toBe(true)
  expect(handle).toHaveBeenCalledOnce()
})

it('allows non-clipboard paste events to reach other handlers', () => {
  let editor!: LexicalEditor
  render(
    <MDXEditor
      markdown="text"
      plugins={[
        imagePlugin(),
        {
          postInit(r) {
            editor = r.getValue(rootEditor$)!
          }
        }
      ]}
    />
  )
  const fallback = vi.fn(() => true)
  editor.registerCommand(PASTE_COMMAND, fallback, COMMAND_PRIORITY_LOW)
  act(() => {
    editor.dispatchCommand(PASTE_COMMAND, new KeyboardEvent('keydown'))
    editor.dispatchCommand(PASTE_COMMAND, new InputEvent('beforeinput'))
    editor.dispatchCommand(PASTE_COMMAND, Object.assign(new Event('paste'), { clipboardData: null }) as ClipboardEvent)
  })
  expect(fallback).toHaveBeenCalledTimes(3)
})
