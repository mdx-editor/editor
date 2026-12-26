import React from 'react'
import { act, render } from '@testing-library/react'
import { undo } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test'
import {
  diffSourcePlugin,
  headingsPlugin,
  linkPlugin,
  listsPlugin,
  maxLengthPlugin,
  MDXEditor,
  type MDXEditorMethods,
  type RealmPlugin,
  type ViewMode
} from '../'

const rangeRectDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
beforeAll(() => {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
})
afterAll(() => {
  if (rangeRectDescriptor) Object.defineProperty(Range.prototype, 'getClientRects', rangeRectDescriptor)
  else Reflect.deleteProperty(Range.prototype, 'getClientRects')
})

function setup(viewMode: ViewMode, markdown: string, plugins: RealmPlugin[]) {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown={markdown} plugins={plugins} />)
  const view = EditorView.findFromDOM(
    container.querySelector<HTMLElement>('.mdxeditor-source-editor .cm-content, .cm-merge-b .cm-content')!
  )!
  const source = () => view.state.doc.toString()

  /** Types one character at a time, like a user does. */
  const type = (text: string) => {
    for (const char of text) {
      const at = view.state.selection.main.head
      act(() => {
        view.dispatch({ changes: { from: at, insert: char }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
      })
    }
  }
  const paste = (text: string) => {
    act(() => {
      view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.paste' })
    })
  }
  const backspace = () => {
    const at = view.state.selection.main.head
    act(() => {
      view.dispatch({ changes: { from: at - 1, to: at }, selection: { anchor: at - 1 }, userEvent: 'delete.backward' })
    })
  }
  const moveToEnd = () => {
    act(() => {
      view.dispatch({ selection: { anchor: view.state.doc.length } })
    })
  }
  moveToEnd()

  return { ref, view, source, type, paste, backspace, moveToEnd }
}

describe.each(['source', 'diff'] as const satisfies readonly ViewMode[])('maxLengthPlugin in %s mode', (viewMode) => {
  const limited = (max: number, markdown: string, extra: RealmPlugin[] = []) =>
    setup(viewMode, markdown, [maxLengthPlugin(max), diffSourcePlugin({ viewMode }), ...extra])

  it('does not let typing exceed the limit', () => {
    const { ref, type } = limited(10, 'Hello')
    type('worldagain')
    // Plain text without spaces: the visible and the raw Markdown length are the same.
    expect(ref.current!.getMarkdown()).toBe('Helloworld')
  })

  it('does not count Markdown syntax', () => {
    const { source, paste } = limited(10, '')
    paste('**abcdefghij**')
    expect(source()).toBe('**abcdefghij**')
  })

  it.each(['**abcdefghij**', '`abcdefghij`', '[hi](https://example.com/long)'])(
    'lets the user delete markup at the limit in %s',
    (text) => {
      const { source, backspace } = limited(text.startsWith('[') ? 2 : 10, text, [linkPlugin()])
      backspace()
      expect(source()).toBe(text.slice(0, -1))
    }
  )

  it('lets inline HTML be typed by hand within the limit', () => {
    const { source, type } = limited(10, 'ab')
    type('<u>cd</u>')
    expect(source()).toBe('ab<u>cd</u>')
  })

  it('stops at the limit while the Markdown cannot be parsed', () => {
    const { source, type } = limited(10, 'abcde')
    type('<fghijklmnop')
    expect(source()).toBe('abcde<fghi')
  })

  it('refuses a paste that would exceed the limit', () => {
    const { source, paste } = limited(10, 'Hello')
    paste('worldagain')
    expect(source()).toBe('Hello')
  })

  it('keeps over-limit content set from outside, which can be edited down but not grown', async () => {
    const { ref, source, type, backspace, moveToEnd } = limited(10, 'Hello')
    await act(async () => {
      ref.current!.setMarkdown('abcdefghijklmno')
      await Promise.resolve()
    })
    expect(source()).toBe('abcdefghijklmno')
    moveToEnd()
    type('p')
    expect(source()).toBe('abcdefghijklmno')
    backspace()
    expect(source()).toBe('abcdefghijklmn')
    type('z')
    expect(source()).toBe('abcdefghijklmn')
  })

  it('counts documents that need the nodes of other plugins', () => {
    const { source, type } = limited(20, '# abc\n\n* def\n\nghi', [headingsPlugin(), listsPlugin()])
    type('jklmnopqrstuvwxyz')
    // 3 + 3 + 3 characters of text, plus 2 between each of the blocks
    expect(source()).toBe('# abc\n\n* def\n\nghijklmnop')
  })

  it('refuses insertMarkdown over the limit', () => {
    const { ref, source } = limited(10, 'Hello')
    act(() => {
      ref.current!.insertMarkdown('worldagain')
    })
    expect(source()).toBe('Hello')
  })

  it('lets undo restore content that is over the limit', () => {
    const { view, source, backspace } = limited(10, 'abcdefghijklmno')
    backspace()
    expect(source()).toBe('abcdefghijklmn')
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe('abcdefghijklmno')
  })

  it('applies when listed after diffSourcePlugin', () => {
    const { source, type } = setup(viewMode, 'Hello', [diffSourcePlugin({ viewMode }), maxLengthPlugin(10)])
    type('worldagain')
    expect(source()).toBe('Helloworld')
  })

  it('does not limit anything without maxLengthPlugin', () => {
    const { source, type } = setup(viewMode, 'Hello', [diffSourcePlugin({ viewMode })])
    type('worldagain')
    expect(source()).toBe('Helloworldagain')
  })
})
