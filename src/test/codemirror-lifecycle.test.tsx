import { changeCodeBlockLanguage } from '../plugins/codemirror/codeBlockActions'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { act, fireEvent, render } from '@testing-library/react'
import { $getRoot, UNDO_COMMAND, REDO_COMMAND, type LexicalEditor } from 'lexical'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { MDXEditor } from '../MDXEditor'
import { codeBlockPlugin, $isCodeBlockNode } from '../plugins/codeblock'
import { codeMirrorPlugin, type CodeBlockLanguageSupport } from '../plugins/codemirror'
import { editorInFocus$, rootEditor$ } from '../plugins/core'

const loaders = vi.hoisted(() => ({ first: vi.fn(), second: vi.fn() }))
const rangeRectDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
const rangeRectsDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')

vi.mock('@codemirror/language-data', () => ({
  languages: [
    { name: 'first', alias: [], extensions: [], load: loaders.first },
    { name: 'second', alias: [], extensions: [], load: loaders.second }
  ]
}))

function deferredSupport() {
  let resolve!: (support: CodeBlockLanguageSupport) => void
  let reject!: (reason: Error) => void
  const promise = new Promise<CodeBlockLanguageSupport>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function renderCodeBlock() {
  let editor!: LexicalEditor
  let focused!: () => string | undefined
  const created: EditorView[] = []
  const destroyed: EditorView[] = []
  const lifecycle = ViewPlugin.define((view) => {
    created.push(view)
    return { destroy: () => destroyed.push(view) }
  })
  const result = render(
    <MDXEditor
      markdown={'```first\noriginal code\n```'}
      plugins={[
        codeBlockPlugin(),
        codeMirrorPlugin({ codeBlockLanguages: { first: 'First', second: 'Second' }, codeMirrorExtensions: [lifecycle] }),
        {
          postInit: (realm) => {
            editor = realm.getValue(rootEditor$)!
            focused = () => realm.getValue(editorInFocus$)?.editorType
          }
        }
      ]}
    />
  )
  const setLanguage = (language: string) => {
    act(() => {
      editor.update(
        () => {
          const node = $getRoot().getFirstChildOrThrow()
          if (!$isCodeBlockNode(node)) {
            throw new Error('Expected a code block')
          }
          node.setLanguage(language)
        },
        { discrete: true }
      )
    })
  }
  return { ...result, editor, focused, created, destroyed, setLanguage }
}

beforeEach(() => {
  vi.clearAllMocks()
  // CodeMirror measures selections, but jsdom does not implement Range geometry.
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 100, 20) })
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
})

afterEach(() => {
  vi.restoreAllMocks()
  if (rangeRectDescriptor) Object.defineProperty(Range.prototype, 'getBoundingClientRect', rangeRectDescriptor)
  else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  if (rangeRectsDescriptor) Object.defineProperty(Range.prototype, 'getClientRects', rangeRectsDescriptor)
  else Reflect.deleteProperty(Range.prototype, 'getClientRects')
})

describe('CodeMirror asynchronous language loading', () => {
  it('disposes the immediate editor even when its language is still loading', async () => {
    const first = deferredSupport()
    loaders.first.mockReturnValue(first.promise)
    const { unmount, created, destroyed } = renderCodeBlock()
    expect(loaders.first).toHaveBeenCalledOnce()
    unmount()

    await act(async () => {
      first.resolve({ extension: [] })
      await first.promise
    })

    expect(created).toHaveLength(1)
    expect(destroyed).toEqual(created)
  })

  it('does not replace the current editor when an older language finishes loading last', async () => {
    const first = deferredSupport()
    const second = deferredSupport()
    loaders.first.mockReturnValue(first.promise)
    loaders.second.mockReturnValue(second.promise)
    const { container, unmount, created, destroyed, setLanguage } = renderCodeBlock()
    setLanguage('second')
    expect(loaders.second).toHaveBeenCalledOnce()

    await act(async () => {
      second.resolve({ extension: EditorView.contentAttributes.of({ 'data-loaded': 'second' }) })
      await second.promise
    })
    expect(created).toHaveLength(2)
    const currentView = created[1]
    act(() => {
      currentView.dispatch({ changes: { from: 0, to: currentView.state.doc.length, insert: 'newer edits' } })
    })

    await act(async () => {
      first.resolve({ extension: EditorView.contentAttributes.of({ 'data-loaded': 'first' }) })
      await first.promise
    })

    expect(created).toHaveLength(2)
    expect(currentView.contentDOM.dataset.loaded).toBe('second')
    expect(container.querySelector('.cm-editor')).toBe(currentView.dom)
    expect(currentView.state.doc.toString()).toBe('newer edits')
    unmount()
    expect(destroyed).toEqual(created)
  })

  it('does not create a fallback editor when a language load rejects after unmount', async () => {
    const first = deferredSupport()
    loaders.first.mockReturnValue(first.promise)
    const warning = vi.spyOn(console, 'warn')
    const { unmount, created } = renderCodeBlock()
    unmount()

    await act(async () => {
      first.reject(new Error('Language download failed'))
      await first.promise.catch(() => undefined)
    })

    expect(warning).toHaveBeenCalledWith('failed to load language support for', 'first')
    expect(created).toHaveLength(1)
  })
})

it('keeps the mounted code view in sync with Lexical undo and redo across selection changes', async () => {
  loaders.first.mockResolvedValue({ extension: [] })
  const { editor, created } = renderCodeBlock()
  await act(async () => {
    await Promise.resolve()
  })
  const view = created[0]
  act(() => {
    editor.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  await act(async () => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'changed' } })
    await Promise.resolve()
  })
  const readCode = () =>
    editor.read(() => {
      const node = $getRoot().getFirstChildOrThrow()
      return $isCodeBlockNode(node) && node.getCode()
    })
  expect(readCode()).toBe('changed')
  await act(async () => {
    editor.dispatchCommand(UNDO_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(readCode()).toBe('original code')
  expect(view.state.doc.toString()).toBe('original code')
  await act(async () => {
    view.dispatch({ selection: { anchor: 1 } })
    await Promise.resolve()
  })
  expect(readCode()).toBe('original code')
  await act(async () => {
    editor.dispatchCommand(REDO_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(view.state.doc.toString()).toBe('changed')
  expect(created).toHaveLength(1)
})

it('binds focus and boundary keys even after a slow language load', async () => {
  const first = deferredSupport()
  loaders.first.mockReturnValue(first.promise)
  const { created, focused, editor } = renderCodeBlock()
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 350))
    first.resolve({ extension: [] })
    await first.promise
  })
  const view = created[0]
  fireEvent.focus(view.contentDOM)
  expect(focused()).toBe('codeblock')
  act(() => {
    view.dispatch({ changes: { from: 0, to: view.state.doc.length } })
  })
  await act(async () => {
    fireEvent.keyDown(view.contentDOM, { key: 'Backspace' })
    await Promise.resolve()
  })
  expect(editor.read(() => $isCodeBlockNode($getRoot().getFirstChild()))).toBe(false)
})

const editorWithExtension = (label?: string) => (
  <MDXEditor
    markdown={'```first\ntext\n```'}
    plugins={[
      codeBlockPlugin(),
      codeMirrorPlugin({
        codeBlockLanguages: { first: 'First' },
        autoLoadLanguageSupport: false,
        codeMirrorExtensions: label ? [EditorView.contentAttributes.of({ 'data-label': label })] : []
      })
    ]}
  />
)

it('adds, replaces and removes extensions without replacing the document or selection', () => {
  const { container, rerender } = render(editorWithExtension())
  const view = EditorView.findFromDOM(container.querySelector<HTMLElement>('.cm-content')!)!
  act(() => {
    view.dispatch({ changes: { from: 4, insert: '!' }, selection: { anchor: 3 } })
  })
  for (const label of ['first', 'next', undefined]) {
    rerender(editorWithExtension(label))
    expect(container.querySelector('.cm-content')).toBe(view.contentDOM)
    expect(view.contentDOM.dataset.label).toBe(label)
    expect(view.state.doc.toString()).toBe('text!')
    expect(view.state.selection.main.head).toBe(3)
  }
})

it.each([false, true])('accepts input before the language loads and respects later focus changes (moved=%s)', async (moved) => {
  const first = deferredSupport()
  loaders.first.mockReturnValue(first.promise)
  const { editor, created, focused, container } = renderCodeBlock()
  act(() => {
    editor.read(() => {
      const node = $getRoot().getFirstChildOrThrow()
      if (!$isCodeBlockNode(node)) throw Error('Missing code block')
      node.select()
    })
  })
  expect(focused()).toBe('codeblock')
  act(() => {
    created[0].dispatch({ changes: { from: 0, insert: 'typed ' } })
  })
  const other = container.querySelector('button')!
  if (moved) other.focus()
  await act(async () => {
    first.resolve({ extension: [] })
    await first.promise
  })
  expect(created[0].state.doc.toString()).toBe('typed original code')
  expect(created[0].hasFocus).toBe(!moved)
  if (moved) expect(other).toHaveFocus()
  else expect(focused()).toBe('codeblock')
})

it('restores focus after changing to a language with a deferred loader', async () => {
  loaders.first.mockResolvedValue({ extension: [] })
  const second = deferredSupport()
  loaders.second.mockReturnValue(second.promise)
  const { editor, created } = renderCodeBlock()
  await act(async () => {
    await Promise.resolve()
  })
  const key = editor.read(() => $getRoot().getFirstChildOrThrow().getKey())
  act(() => {
    created[0].focus()
  })
  await act(async () => {
    changeCodeBlockLanguage(editor, key, 'second')
    await Promise.resolve()
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(loaders.second).toHaveBeenCalledOnce()
  await act(async () => {
    second.resolve({ extension: [] })
    await second.promise
  })
  expect(created[1].hasFocus).toBe(true)
})

it('has a public class around the code editor and its toolbar', () => {
  loaders.first.mockReturnValue(deferredSupport().promise)
  const { container } = renderCodeBlock()

  const codeBlockEditor = container.querySelector('.mdxeditor-code-block-editor')

  expect(codeBlockEditor?.querySelector('.cm-editor')).toHaveTextContent('original code')
  expect(codeBlockEditor?.querySelector('[title="Delete code block"]')).toBeInTheDocument()
})
