import React from 'react'
import * as lexical from 'lexical'
import * as markdownImport from '../importMarkdownToLexical'
import { act, render } from '@testing-library/react'
import { isolateHistory, undo } from '@codemirror/commands'
import { deleteMarkupBackward } from '@codemirror/lang-markdown'
import { EditorState, type Extension, Prec, StateEffect, Text } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { type Realm } from '@mdxeditor/gurx'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import {
  addImportVisitor$,
  addLexicalNode$,
  codeBlockPlugin,
  diffSourcePlugin,
  directivesPlugin,
  frontmatterPlugin,
  jsxPlugin,
  imagePlugin,
  tablePlugin,
  thematicBreakPlugin,
  headingsPlugin,
  linkPlugin,
  listsPlugin,
  maxLengthPlugin,
  quotePlugin,
  MDXEditor,
  type MDXEditorMethods,
  type RealmPlugin,
  type ViewMode
} from '../'
import { realmPlugin } from '../RealmWithPlugins'
import { visibleLength } from '../plugins/diff-source/maxLengthExtension'
import { viewMode$ } from '../plugins/core'

// Native ESM exports cannot be spied on directly. Keep the real implementations.
vi.mock(import('lexical'), async (load) => ({ ...(await load()) }))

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
  return { ref, container, ...drive(container) }
}

/** Finds the CodeMirror view that is mounted now and puts the caret at its end. */
function drive(container: HTMLElement) {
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

  return { view, source, type, paste, backspace, moveToEnd }
}

/** Turns an inserted ellipsis into three dots, like a typography extension of the host. */
const expandEllipsis = EditorState.transactionFilter.of((transaction) => {
  const changes: { from: number; to: number; insert: string }[] = []
  transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    if (inserted.toString() === '…') changes.push({ from, to, insert: '...' })
  })
  return changes.length > 0 ? { changes } : transaction
})

describe.each(['source', 'diff'] as const satisfies readonly ViewMode[])('maxLengthPlugin in %s mode', (viewMode) => {
  const limited = (max: number, markdown: string, extra: RealmPlugin[] = []) =>
    setup(viewMode, markdown, [maxLengthPlugin(max), diffSourcePlugin({ viewMode }), ...extra])

  it.each([true, false])('avoids full imports during large edits (limit enabled: %s)', (enabled) => {
    const plugins = [
      diffSourcePlugin({ viewMode }),
      frontmatterPlugin(),
      directivesPlugin({ directiveDescriptors: [] }),
      jsxPlugin({ jsxComponentDescriptors: [] }),
      headingsPlugin(),
      listsPlugin(),
      quotePlugin(),
      linkPlugin(),
      tablePlugin(),
      codeBlockPlugin({ codeBlockEditorDescriptors: [{ match: () => true, priority: 0, Editor: () => null }] }),
      imagePlugin(),
      thematicBreakPlugin()
    ]
    if (enabled) plugins.push(maxLengthPlugin(120000))
    const { source, paste, type, backspace, moveToEnd } = setup(viewMode, '', plugins)
    const body = 'This is (ordinary) **formatted** paragraph text.\n\n'.repeat(2000) + '- end'
    const extra = '**Bold** — it’s 🙂 and `code`\n\n1. item\n   - child\n\n- [x] task\n\n> quote\n\n```js\nfoo()\n```\n\n'
    const markdown =
      extra + '# Heading\n\n[Read more](https://example.com/a?b=1&c=2) at 50%\n\n| A | B |\n| --- | --- |\n| a | b |\n\n' + body
    using imports = vi.spyOn(markdownImport, 'importMarkdownToLexical')
    using editors = vi.spyOn(lexical, 'createEditor')
    paste(markdown)
    moveToEnd()
    type('ing')
    backspace()
    expect(source()).toBe(markdown + 'in')
    expect(imports).not.toHaveBeenCalled()
    expect(editors).not.toHaveBeenCalled()
  })

  it('checks a local edit without flattening the whole CodeMirror document again', () => {
    const { view, paste } = limited(150000, '', [listsPlugin()])
    paste('Paragraph\n\n- item\n\n'.repeat(5000) + 'end')
    // Isolate the length filter from the view listener that publishes Markdown.
    using strings = vi.spyOn(Text.prototype, 'toString')
    const { state } = view.state.update({ changes: { from: view.state.doc.length, insert: 's' } })
    expect(state.doc.length).toBe(view.state.doc.length + 1)
    expect(strings.mock.contexts.some((doc) => doc === state.doc)).toBe(false)
  })

  it('bounds imported length through nested lists, restarts and quotes', () => {
    const { view } = limited(1000, '', [quotePlugin(), listsPlugin(), headingsPlugin()])
    const blocks = ['> > a', '- - - b', '1. c\n1) d', '#', 'abc', '- [ ] task']
    for (const first of blocks) {
      for (const second of blocks) {
        const { state } = view.state.update({ changes: { from: 0, insert: first + '\n' + second } })
        const { blockMarkers, imported } = state.field(visibleLength)
        expect(blockMarkers).not.toBeNull()
        expect(imported()).toBeLessThanOrEqual(state.doc.length + 2 * (state.doc.lines + blockMarkers!))
      }
    }
  })

  it('updates the block marker count across line joins, splits and multiple edits', () => {
    const { view, paste } = limited(100, '', [listsPlugin()])
    paste('abc\n- one\n- two')
    const joined = view.state.update({ changes: { from: 3, to: 4 } }).state
    expect(joined.field(visibleLength).blockMarkers).toBe(1)
    const split = joined.update({
      changes: [
        { from: 3, insert: '\n' },
        { from: 5, insert: 'a' },
        { from: 9, to: 11 }
      ]
    }).state
    expect(split.doc.toString()).toBe('abc\n- aone\ntwo')
    expect(split.field(visibleLength).blockMarkers).toBe(1)
    const invalid = split.update({ changes: { from: 0, insert: '>' } }).state
    expect(invalid.field(visibleLength).blockMarkers).toBeNull()
  })

  it('counts adjacent quote and list markers without counting punctuation inside words', () => {
    const { view, paste } = limited(150, '', [listsPlugin(), quotePlugin()])
    paste('>1. - a\n>>+ b\nword- 1234567890. text\na\t* child')
    expect(view.state.field(visibleLength).blockMarkers).toBe(7)
  })

  it.each(['::', ':::', ':'])('keeps the previous visible count until a %s directive name is complete', (marker) => {
    const { source, type } = limited(20, '**abcd**', [
      directivesPlugin({
        directiveDescriptors: [
          { name: 'highlights', testNode: (node) => node.name === 'highlights', attributes: [], hasChildren: false, Editor: () => null }
        ]
      })
    ])
    type('\n\n' + marker + 'highlights')
    expect(source()).toBe('**abcd**\n\n' + marker + 'highlights')
  })

  it('shares an exact count between the filter and the accepted edit', () => {
    const { source, type, moveToEnd } = limited(5, '> a', [quotePlugin()])
    using imports = vi.spyOn(markdownImport, 'importMarkdownToLexical')
    using editors = vi.spyOn(lexical, 'createEditor')
    type('b')
    moveToEnd()
    expect(source()).toBe('> ab')
    expect(imports).toHaveBeenCalledTimes(1)
    expect(editors).toHaveBeenCalledTimes(1)
  })

  it('does not let typing exceed the limit', () => {
    const { ref, type } = limited(10, 'Hello')
    type('worldagain')
    // Plain text without spaces: the visible and the raw Markdown length are the same.
    expect(ref.current!.getMarkdown()).toBe('Helloworld')
  })

  it('keeps temporary IME text out of published Markdown and undo history', async () => {
    const { view, source, ref, type } = limited(5, 'abcd')
    type('e')
    await act(async () => {
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      view.dispatch({ changes: { from: 5, insert: 'hana' }, userEvent: 'input.type.compose.start' })
      expect(source()).toBe('abcdehana')
      expect(ref.current!.getMarkdown()).toBe('abcde')
      view.dispatch({ changes: { from: 5, to: 9, insert: '花' }, userEvent: 'input.type.compose' })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '花' }))
      await Promise.resolve()
    })
    expect(source()).toBe('abcde')
    expect(ref.current!.getMarkdown()).toBe('abcde')
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe('abcd')
  })

  it.each([
    ['wonderful', 'wonde'],
    ['**wonderful**', '**won'],
    ['abcd🙂', 'abcd'],
    ['abcdé', 'abcdé'],
    ['abcde\u0301', 'abcd'],
    ['ab👩‍💻', 'ab']
  ])('trims the committed word %s at a grapheme boundary', async (word, kept) => {
    const { view, source, ref } = limited(10, '12345')
    await act(async () => {
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      view.dispatch({ changes: { from: 5, insert: word }, userEvent: 'input.type.compose.start' })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: word }))
      await Promise.resolve()
    })
    expect(source()).toBe('12345' + kept)
    expect(ref.current!.getMarkdown()).toBe(source())
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe('12345')
  })

  it.each([
    ['wonderful', 'abwoncd'],
    ['e\u0301👩‍💻', 'abe\u0301cd'],
    ['👩‍💻', 'abXYcd']
  ])('preserves both sides of a selection replaced with %s', async (word, expected) => {
    const { view, source } = limited(7, 'abXYc')
    await act(async () => {
      view.dispatch({ changes: { from: 5, insert: 'd' }, annotations: isolateHistory.of('full') })
      view.dispatch({ selection: { anchor: 2, head: 4 } })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      view.dispatch({ changes: { from: 2, to: 4, insert: word }, userEvent: 'input.type.compose.start' })
      view.dispatch({ effects: StateEffect.appendConfig.of(EditorState.tabSize.of(7)) })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: word }))
      await Promise.resolve()
    })
    expect(source()).toBe(expected)
    expect(view.state.tabSize).toBe(7)
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe(expected === 'abXYcd' ? 'abXYc' : 'abXYcd')
  })

  it('checks a deletion before the final IME measurement without publishing overflow', async () => {
    const { view, source, ref } = limited(10, '12345')
    await act(async () => {
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      view.dispatch({ changes: { from: 5, insert: 'wonderful' }, userEvent: 'input.type.compose.start' })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
      view.dispatch({ changes: { from: 13, to: 14 }, userEvent: 'delete.backward' })
      expect(ref.current!.getMarkdown()).toBe('12345')
      await new Promise<number>((resolve) => requestAnimationFrame(resolve))
    })
    expect(source()).toBe('12345wonde')
    expect(ref.current!.getMarkdown()).toBe(source())
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe('12345')
  })

  it('skips a rejected composition when undoing an isolated edit', async () => {
    const { view, source } = limited(5, 'abcd')
    act(() => {
      view.dispatch({ changes: { from: 4, insert: 'e' }, annotations: isolateHistory.of('full') })
    })
    await act(async () => {
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      view.dispatch({ changes: { from: 5, insert: 'word' }, userEvent: 'input.type.compose.start' })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: 'word' }))
      await Promise.resolve()
    })
    expect(source()).toBe('abcde')
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe('abcd')
  })

  it('does not count Markdown syntax', () => {
    const { source, paste } = limited(10, '')
    paste('**abcdefghij**')
    expect(source()).toBe('**abcdefghij**')
  })

  it('uses the exact count when ordinary paragraphs gain unfinished markup', () => {
    const { source, paste, type } = limited(10, '')
    paste('a **bc**')
    type('<123456')
    expect(source()).toBe('a **bc**<12345')
  })

  it('keeps the previous visible count when a code fence has no editor', () => {
    const { source, type } = limited(20, '**abcd**')
    type('\n\n```abcdefghijkl')
    expect(source()).toBe('**abcd**\n\n```abcdefghijk')
  })

  it('defers importing paragraphs and flat bullets with common plugins until an exact count is needed', () => {
    const { view, source, paste, type } = limited(24, '', [headingsPlugin(), listsPlugin(), quotePlugin(), linkPlugin()])
    paste('a (b) **c**\n\n- d')
    expect(view.state.field(visibleLength).blockMarkers).toBe(1)
    type('<1234567890123')
    // Seven visible characters, two before the list, one item, two after it.
    expect(source()).toBe('a (b) **c**\n\n- d<12345678901')
  })

  it('counts block separators and the trailing paragraph after an empty heading', () => {
    const { source, paste } = limited(4, '', [headingsPlugin()])
    paste('a\n#')
    expect(source()).toBe('')
  })

  it('counts the trailing paragraph after a quote even when the raw Markdown fits', () => {
    const { source, paste } = limited(2, '', [quotePlugin()])
    paste('>a')
    expect(source()).toBe('')
  })

  it('uses the exact count when a plugin registers a custom node', () => {
    class CustomNode extends lexical.TextNode {
      static getType() {
        return 'custom-text'
      }
      static clone(node: CustomNode) {
        return new CustomNode(node.__text, node.__key)
      }
    }
    const { view, type } = limited(10, '', [
      {
        init: (realm) => {
          realm.pub(addLexicalNode$, CustomNode)
        }
      }
    ])
    type('a')
    expect(view.state.field(visibleLength).blockMarkers).toBeNull()
  })

  it('counts text added by custom text visitors even for short input', () => {
    const { source, type } = limited(5, '', [
      {
        init(realm) {
          realm.pub(addImportVisitor$, {
            priority: 1000,
            testNode: 'text',
            visitNode({ mdastNode, actions }) {
              if (mdastNode.type === 'text') mdastNode.value = mdastNode.value.repeat(2)
              actions.nextVisitor()
            }
          })
        }
      }
    ])
    type('abc')
    expect(source()).toBe('ab')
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

  describe.each(['before', 'after'] as const)('when listed %s diffSourcePlugin', (order) => {
    /** Inserts from a parent layout effect. In diff mode, this runs before the CodeMirror view exists. */
    const insertBeforeMount = (
      max: number,
      markdown: string,
      inserted: string,
      extra: RealmPlugin[] = [],
      codeMirrorExtensions: Extension[] = []
    ) => {
      const limit = maxLengthPlugin(max)
      const diffSource = diffSourcePlugin({ viewMode, codeMirrorExtensions })
      const plugins = [...(order === 'before' ? [limit, diffSource] : [diffSource, limit]), ...extra]
      const ref = React.createRef<MDXEditorMethods>()
      const Parent = () => {
        React.useLayoutEffect(() => {
          ref.current!.insertMarkdown(inserted)
        }, [])
        return <MDXEditor ref={ref} markdown={markdown} plugins={plugins} />
      }
      render(<Parent />)
      return ref.current!.getMarkdown()
    }

    it('refuses an insertion over the limit from a parent layout effect', () => {
      expect(insertBeforeMount(10, '**abcdefghij**', 'x')).toBe('**abcdefghij**')
    })

    it('measures a document that needs plugins that are initialized later', () => {
      // The raw length is over the limit, the visible one is not.
      expect(insertBeforeMount(9, 'ab\n\n## c\n\nd', '<', [headingsPlugin()])).toBe('<ab\n\n## c\n\nd')
    })

    it('accepts an insertion within the limit from a parent layout effect', () => {
      expect(insertBeforeMount(10, '**abcdefgh**', '<')).toBe('<**abcdefgh**')
    })

    it('counts what a custom filter makes of an insertion', () => {
      expect(insertBeforeMount(10, 'abcdefghi', '…', [], [expandEllipsis])).toBe('abcdefghi')
    })
  })

  it('gives no room back for text removed while the Markdown cannot be parsed', () => {
    const url = `[a](https://example.com/${'x'.repeat(100)})`
    const { view, source, type, paste, moveToEnd } = limited(10, url, [linkPlugin()])
    type('<f')
    const from = url.indexOf('x'.repeat(100))
    act(() => {
      view.dispatch({ changes: { from, to: from + 100 }, userEvent: 'delete.selection' })
    })
    moveToEnd()
    paste('y'.repeat(8))
    expect(source()).toBe('[a](https://example.com/)<f')
    paste('y'.repeat(7))
    expect(source()).toBe('[a](https://example.com/)<fyyyyyyy')
  })

  /** Leaves the Markdown unparsable, then switches between source and diff mode. */
  const typeAndSwitchMode = (max: number) => {
    let realm!: Realm
    const captureRealm = realmPlugin({
      init(r) {
        realm = r
      }
    })
    const editor = limited(max, '**abcdefgh**', [captureRealm()])
    editor.type('<f')
    act(() => {
      realm.pub(viewMode$, viewMode === 'source' ? 'diff' : 'source')
    })
    const switched = drive(editor.container)
    expect(switched.view).not.toBe(editor.view)
    return switched
  }

  it('refuses a replacement over the limit after a mode switch', () => {
    const { view, source } = typeAndSwitchMode(10)
    act(() => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'abcdefghijk' }, userEvent: 'input.paste' })
    })
    expect(source()).toBe('**abcdefgh**<f')
  })

  it('carries the count over a mode switch', () => {
    const { source, type } = typeAndSwitchMode(11)
    type('op')
    expect(source()).toBe('**abcdefgh**<fo')
  })

  it.each([
    ['a custom filter', expandEllipsis],
    ['a custom filter with the highest precedence', Prec.highest(expandEllipsis)]
  ])('counts what %s makes of an edit', (_, filter) => {
    const { source, type } = setup(viewMode, 'abcdefghi', [
      maxLengthPlugin(10),
      diffSourcePlugin({ viewMode, codeMirrorExtensions: [filter] })
    ])
    type('…')
    expect(source()).toBe('abcdefghi')
  })

  it('gives room back for text typed and removed while the Markdown cannot be parsed', () => {
    const { source, type, backspace } = limited(10, '**abcdefg**')
    type('<fo')
    backspace()
    type('xy')
    expect(source()).toBe('**abcdefg**<fx')
  })

  it('refuses to add to a document that exceeds the limit after removing markup', () => {
    const { view, source, type, backspace } = limited(10, '[a](https://example.com/long)', [linkPlugin()])
    backspace()
    act(() => {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: 'abcdefghijk' }, userEvent: 'input.paste' })
    })
    expect(source()).toBe('[a](https://example.com/long')
    type(')')
    expect(source()).toBe('[a](https://example.com/long)')
  })

  it('lets a list marker be removed from over-limit content', () => {
    const { view, source } = limited(5, '* a\n* abcdefghij', [listsPlugin()])
    act(() => {
      view.dispatch({ selection: { anchor: '* a\n* '.length } })
    })
    act(() => {
      expect(deleteMarkupBackward(view)).toBe(true)
    })
    expect(source()).toBe('* a\n  abcdefghij')
  })

  it('counts the raw length of unparsable content set from outside', async () => {
    const { ref, source, type, moveToEnd } = limited(10, 'Hello')
    await act(async () => {
      ref.current!.setMarkdown('abc <f')
      await Promise.resolve()
    })
    moveToEnd()
    type('ghijk')
    expect(source()).toBe('abc <fghij')
  })

  const longUrl = `[a](https://example.com/${'x'.repeat(40)})`

  it('does not count text that undo puts back while the Markdown cannot be parsed', () => {
    const { view, source, type, moveToEnd } = limited(10, longUrl, [linkPlugin()])
    type('<u')
    const from = longUrl.indexOf('x'.repeat(40))
    act(() => {
      view.dispatch({ changes: { from, to: from + 40 }, userEvent: 'delete.selection' })
    })
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe(`${longUrl}<u`)
    moveToEnd()
    type('>b</u>')
    expect(source()).toBe(`${longUrl}<u>b</u>`)
  })

  it('does not count text that undo puts back behind unfinished syntax', () => {
    const { view, source, type } = limited(10, longUrl, [linkPlugin()])
    act(() => {
      view.dispatch({ selection: { anchor: 0 } })
    })
    type('<u')
    act(() => {
      view.dispatch({ changes: { from: 2, to: view.state.doc.length }, annotations: isolateHistory.of('full') })
    })
    act(() => {
      expect(undo(view)).toBe(true)
    })
    expect(source()).toBe(`<u${longUrl}`)
    act(() => {
      view.dispatch({ selection: { anchor: 2 } })
    })
    type('>b</u>')
    expect(source()).toBe(`<u>b</u>${longUrl}`)
  })

  it('lets removed text be typed again while the Markdown cannot be parsed', () => {
    const { source, type, backspace } = limited(4, 'ab<u>cd</u>')
    backspace()
    backspace()
    backspace()
    type('/u>')
    expect(source()).toBe('ab<u>cd</u>')
    type('e')
    expect(source()).toBe('ab<u>cd</u>')
  })

  it('counts the raw length of content that could never be parsed', () => {
    const { source, type, backspace } = limited(10, '**abc**<fg')
    type('h')
    expect(source()).toBe('**abc**<fg')
    backspace()
    type('ij')
    expect(source()).toBe('**abc**<fi')
  })

  it('refuses pasted blanks over the limit', () => {
    const { view, source } = limited(10, `${longUrl}b`, [linkPlugin()])
    act(() => {
      view.dispatch({ changes: { from: 2, to: longUrl.length, insert: ' '.repeat(20) }, userEvent: 'input.paste' })
    })
    expect(source()).toBe(`${longUrl}b`)
  })

  it('does not limit anything without maxLengthPlugin', () => {
    const { source, type } = setup(viewMode, 'Hello', [diffSourcePlugin({ viewMode })])
    type('worldagain')
    expect(source()).toBe('Helloworldagain')
  })
})
