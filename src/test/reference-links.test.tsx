import React from 'react'
import { act, render, waitFor } from '@testing-library/react'
import { Realm } from '@mdxeditor/gurx'
import { $createParagraphNode, $createTextNode, $getRoot, getNearestEditorFromDOMNode } from 'lexical'
import * as Mdast from 'mdast'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import {
  AdmonitionDirectiveDescriptor,
  GenericJsxEditor,
  MDXEditor,
  type MDXEditorMethods,
  type MdastImportVisitor,
  type RealmPlugin,
  addImportVisitor$,
  diffSourcePlugin,
  directivesPlugin,
  headingsPlugin,
  imagePlugin,
  jsxPlugin,
  linkPlugin,
  listsPlugin,
  quotePlugin,
  tablePlugin,
  viewMode$
} from '../'

const rangeRectDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
beforeAll(() => {
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})
afterAll(() => {
  if (rangeRectDescriptor) Object.defineProperty(Range.prototype, 'getClientRects', rangeRectDescriptor)
  else Reflect.deleteProperty(Range.prototype, 'getClientRects')
  vi.unstubAllGlobals()
})

function setup(markdown: string, plugins: RealmPlugin[] = [headingsPlugin(), linkPlugin(), imagePlugin(), quotePlugin(), listsPlugin()]) {
  const ref = React.createRef<MDXEditorMethods>()
  const onError = vi.fn()
  const onChange = vi.fn()
  const rendered = render(<MDXEditor ref={ref} markdown={markdown} onError={onError} onChange={onChange} plugins={plugins} />)
  return { ref, onError, onChange, ...rendered }
}

describe('CommonMark reference links and reference images', () => {
  it.each([
    [
      'full, collapsed, and shortcut links with title',
      '# Title\n\nSee [the docs][1], [guide][], and [home].\n\n## Next\n\nMore text.\n\n[1]: https://example.com/docs "Docs"\n[guide]: https://example.com/guide\n[home]: https://example.com/home',
      '# Title\n\nSee [the docs](https://example.com/docs "Docs"), [guide](https://example.com/guide), and [home](https://example.com/home).\n\n## Next\n\nMore text.'
    ],
    [
      'normalized identifiers (whitespace, case, Unicode) and inline formatting',
      '[foo\tbar]: https://first.example.com "First"\n[SS]: https://example.com/ss\n\nSee [**bold** and *italic* `code`][  FOO\n  bar ] and [ß][ß].',
      'See [**bold** and *italic* `code`](https://first.example.com "First") and [ß](https://example.com/ss).'
    ],
    [
      'reference images (including nested inside a reference link)',
      '![logo][i] ![badge][] ![icon] [![linked][i]][s]\n\nAfter.\n\n[i]: logo.png "Logo"\n[badge]: badge.svg\n[icon]: icon.png\n[s]: https://example.com',
      '![logo](logo.png "Logo") ![badge](badge.svg) ![icon](icon.png) [![linked](logo.png "Logo")](https://example.com)\n\nAfter.'
    ],
    [
      'definitions inside blockquotes and lists',
      'Links: [q][q] and [l][l].\n\n> Quoted\n>\n> [q]: https://quote.example.com\n\n* Item\n\n  [l]: https://list.example.com',
      'Links: [q](https://quote.example.com) and [l](https://list.example.com).\n\n> Quoted\n\n* Item'
    ]
  ])('resolves %s', (_label, markdown, expected) => {
    const { ref, onError } = setup(markdown)
    expect(onError).not.toHaveBeenCalled()
    expect(ref.current!.getMarkdown()).toBe(expected)
  })

  it('saves subsequent rich-text edits after importing reference links', () => {
    const { ref, onChange, container } = setup('See [docs][1].\n\n[1]: https://example.com', [linkPlugin()])
    onChange.mockClear()
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]')!)!
    act(() => {
      editor.update(() => $getRoot().append($createParagraphNode().append($createTextNode('Added'))), { discrete: true })
    })
    expect(ref.current!.getMarkdown()).toBe('See [docs](https://example.com).\n\nAdded')
    expect(onChange).toHaveBeenCalledWith('See [docs](https://example.com).\n\nAdded', false)
  })

  it.each([
    ['standalone markdown comment', 'Before.\n\n[//]: # (TODO: keep this)\n\nAfter.', [linkPlugin(), imagePlugin()]],
    ['comment alongside a resolved reference', 'See [docs][1].\n\n[1]: https://example.com\n[//]: # (TODO: keep this)', [linkPlugin()]],
    [
      'duplicate definition with different target',
      'See [docs][1].\n\n[1]: https://first.example.com\n[1]: https://second.example.com',
      [linkPlugin()]
    ],
    ['footnote-like shortcut reference', 'Text [^1].\n\n[^1]: bar', [linkPlugin(), imagePlugin()]],
    ['footnote-like full reference', 'Text [ref][^1].\n\n[^1]: https://example.com', [linkPlugin()]],
    ['footnote-like image reference', '![^1]\n\n[^1]: image.png', [imagePlugin()]],
    ['missing linkPlugin', 'See [docs][1].\n\n[1]: https://example.com', []],
    ['missing imagePlugin', '![logo][1]\n\n[1]: logo.png', [linkPlugin()]]
  ])('preserves source and reports an error for %s', (_label, markdown, plugins) => {
    const { ref, onError } = setup(markdown, plugins)
    expect(onError).toHaveBeenCalled()
    expect(ref.current!.getMarkdown()).toBe(markdown)
  })

  it('lets custom and catch-all import visitors take precedence without dropping definitions', () => {
    const caught: string[] = []
    const catchAll: RealmPlugin = {
      init: (r) => {
        r.pub(addImportVisitor$, { testNode: () => true, priority: -1000, visitNode: ({ mdastNode }) => caught.push(mdastNode.type) })
      }
    }
    const first = setup('[a][1] ![b][2]\n\n[1]: https://example.com\n[2]: img.png', [linkPlugin(), imagePlugin(), catchAll])
    expect(first.onError).not.toHaveBeenCalled()
    expect(caught).toEqual(['linkReference', 'imageReference', 'definition', 'definition'])
    first.unmount()

    const linkOnly: MdastImportVisitor<Mdast.LinkReference> = {
      testNode: 'linkReference',
      visitNode: ({ mdastNode }) => caught.push(mdastNode.identifier)
    }
    const second = setup('[a][1]\n\n[1]: https://example.com', [
      linkPlugin(),
      {
        init: (r) => {
          r.pub(addImportVisitor$, linkOnly)
        }
      }
    ])
    expect(caught.at(-1)).toBe('1')
    expect(second.onError).toHaveBeenCalled()
  })

  it('works via setMarkdown, insertMarkdown, and switching from source mode to rich-text mode', async () => {
    let realm!: Realm
    const { ref, onError, container } = setup('Initial', [{ postInit: (r) => (realm = r) }, linkPlugin(), diffSourcePlugin()])
    await act(async () => {
      ref.current!.setMarkdown('Updated [link][1].\n\n[1]: https://set.example.com')
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('Updated [link](https://set.example.com).')

    const rootEditor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]')!)!
    act(() => {
      rootEditor.update(() => $getRoot().selectEnd(), { discrete: true, tag: 'skip-dom-selection' })
    })
    await act(async () => {
      ref.current!.insertMarkdown('and [inserted][2]\n\n[2]: https://insert.example.com')
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('Updated [link](https://set.example.com).and [inserted](https://insert.example.com)')

    act(() => {
      realm.pub(viewMode$, 'source')
    })
    await act(async () => {
      ref.current!.setMarkdown('From source [ref][s].\n\n[s]: https://source.example.com')
      await Promise.resolve()
    })
    await act(async () => {
      realm.pub(viewMode$, 'rich-text')
      await Promise.resolve()
    })
    expect(onError).not.toHaveBeenCalled()
    expect(ref.current!.getMarkdown()).toBe('From source [ref](https://source.example.com).')
  })

  it('resolves references inside tables, directives, and JSX components against outer definitions', async () => {
    const markdown =
      '| H1 | H2 |\n| --- | --- |\n| [tbl][t] | ![img][i] |\n\n:::note\n[dir][d]\n:::\n\n<Callout>\n[jsx][j]\n</Callout>\n\n[t]: https://table.example.com\n[i]: cell.png "Cell"\n[d]: https://directive.example.com\n[j]: https://jsx.example.com'
    const { ref, onError, container } = setup(markdown, [
      linkPlugin(),
      imagePlugin(),
      tablePlugin(),
      directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
      jsxPlugin({ jsxComponentDescriptors: [{ name: 'Callout', kind: 'flow', hasChildren: true, props: [], Editor: GenericJsxEditor }] })
    ])
    expect(onError).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(container.querySelector('a[href="https://table.example.com"]')).not.toBeNull()
      expect(container.querySelector('a[href="https://directive.example.com"]')).not.toBeNull()
      expect(container.querySelector('a[href="https://jsx.example.com"]')).not.toBeNull()
    })
    expect(ref.current!.getMarkdown()).toContain('![img](cell.png "Cell")')
  })
})
