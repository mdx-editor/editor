import type { Realm } from '@mdxeditor/gurx'
import { act, render } from '@testing-library/react'
import { $createParagraphNode, $createTextNode, $getRoot, getNearestEditorFromDOMNode } from 'lexical'
import React from 'react'
import { expect, it, vi } from 'vite-plus/test'
import {
  AdmonitionDirectiveDescriptor,
  GenericDirectiveEditor,
  GenericJsxEditor,
  MDXEditor,
  type MDXEditorMethods,
  type RealmPlugin,
  addImportVisitor$,
  diffSourcePlugin,
  directivesPlugin,
  jsxPlugin,
  tablePlugin,
  viewMode$
} from '../'
import { getImportPoint } from '../utils/getImportPoint'

const Raw = () => <span>raw content</span>

function setup(markdown: string, escapeUnknownTextDirectives = false, extra: RealmPlugin[] = []) {
  const ref = React.createRef<MDXEditorMethods>()
  const onError = vi.fn<(error: { source: string; error: string }) => void>()
  const onChange = vi.fn()
  const plugins = [
    tablePlugin(),
    directivesPlugin({
      directiveDescriptors: [
        AdmonitionDirectiveDescriptor,
        { name: 'raw', attributes: [], hasChildren: true, testNode: (node) => node.name === 'raw', Editor: Raw },
        { name: 'box', attributes: [], hasChildren: true, testNode: (node) => node.name === 'box', Editor: GenericDirectiveEditor }
      ],
      escapeUnknownTextDirectives
    }),
    jsxPlugin({
      jsxComponentDescriptors: [
        { name: 'Callout', kind: 'flow', props: [], hasChildren: true, Editor: GenericJsxEditor },
        { name: 'Raw', kind: 'flow', props: [], hasChildren: true, Editor: Raw }
      ]
    }),
    diffSourcePlugin(),
    ...extra
  ]
  const view = render(<MDXEditor ref={ref} markdown={markdown} plugins={plugins} onError={onError} onChange={onChange} />)
  return { ref, onError, onChange, ...view }
}

const table = '| image |\n|---|\n| redis:alpine |'

it.each([
  'run redis:alpine',
  ':::box\nredis:alpine\n:::',
  table,
  ':::note\nredis:alpine\n:::',
  '<Callout>\n**redis:alpine**\n</Callout>',
  '| image |\n|---|\n| <Unknown /> |'
])('keeps the original source on an unsupported construct in %s', (markdown) => {
  const { ref, onError, onChange, getByText } = setup(markdown)
  expect(onError).toHaveBeenCalledOnce()
  expect(onError.mock.calls[0][0].source).toBe(markdown)
  expect(onError.mock.calls[0][0].error).toContain('Parsing of the following')
  expect(getByText(/fix the errors in source mode/)).toBeTruthy()
  expect(onChange).not.toHaveBeenCalled()
  expect(ref.current!.getMarkdown()).toBe(markdown)
})

it('respects escapeUnknownTextDirectives in table cells', () => {
  const { onError, container } = setup(table, true)
  expect(onError).not.toHaveBeenCalled()
  expect(container.querySelector('table')?.textContent).toContain('redis:alpine')
})

it('lets custom visitors consume nested nodes with their own children', () => {
  const { onError, container } = setup('| image |\n|---|\n| <Custom>redis:alpine</Custom> |', false, [
    {
      init(realm) {
        realm.pub(addImportVisitor$, {
          testNode: (node) => node.type === 'mdxJsxTextElement' && node.name === 'Custom',
          visitNode({ lexicalParent }) {
            getImportPoint(lexicalParent).append($createTextNode('custom content'))
          }
        })
      }
    }
  ])
  expect(onError).not.toHaveBeenCalled()
  expect(container.querySelector('table')?.textContent).toContain('custom content')
})

it('opens the unchanged table in source mode and accepts a correction', async () => {
  let realm!: Realm
  const { ref, queryByText, container } = setup(table, false, [{ postInit: (r) => (realm = r) }])
  act(() => {
    realm.pub(viewMode$, 'source')
  })
  expect(ref.current!.getMarkdown()).toBe(table)
  act(() => {
    ref.current!.setMarkdown(table.replace('redis:alpine', 'redis'))
  })
  await act(async () => {
    realm.pub(viewMode$, 'rich-text')
    await Promise.resolve()
  })
  expect(queryByText(/fix the errors in source mode/)).toBeNull()
  expect(container.querySelector('table')?.textContent).toContain('redis')
})

it.each([':::raw\n- a\n:::', '<Raw>\n- a\n</Raw>'])('leaves children to custom editors in %s', (markdown) => {
  const { onError, getByText } = setup(markdown)
  expect(onError).not.toHaveBeenCalled()
  expect(getByText('raw content')).toBeTruthy()
})

it.each(['redis:alpine', table])('rejects an invalid insertion without replacing the document: %s', async (invalid) => {
  const { ref, container, onError, onChange, queryByText } = setup('keep me')
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]')!)!
  act(() => {
    editor.update(() => $getRoot().selectEnd(), { discrete: true, tag: 'skip-dom-selection' })
  })
  onChange.mockClear()
  await act(async () => {
    ref.current!.insertMarkdown('prefix\n\n' + invalid)
    await Promise.resolve()
  })
  expect(onError).toHaveBeenCalledOnce()
  expect(onError.mock.calls[0][0].source).toBe('prefix\n\n' + invalid)
  expect(ref.current!.getMarkdown()).toBe('keep me')
  expect(onChange).not.toHaveBeenCalled()
  expect(queryByText(/fix the errors in source mode/)).toBeNull()
  expect(container.querySelector('[contenteditable="true"]')?.textContent).toBe('keep me')
})

it('respects a custom visitor for the paragraph that wraps table cell content', () => {
  const { onError, container } = setup(table, false, [
    {
      init(realm) {
        realm.pub(addImportVisitor$, {
          priority: 100,
          testNode: 'paragraph',
          visitNode({ lexicalParent, mdastNode, actions }) {
            if (mdastNode.type !== 'paragraph' || !mdastNode.children.some((child) => child.type === 'textDirective')) {
              actions.nextVisitor()
              return
            }
            getImportPoint(lexicalParent).append($createParagraphNode().append($createTextNode('custom content')))
          }
        })
      }
    }
  ])
  expect(onError).not.toHaveBeenCalled()
  expect(container.querySelector('table')?.textContent).toContain('custom content')
})

it('reports unsupported table content when paragraph middleware delegates to the default visitor', () => {
  const { onError, ref } = setup(table, false, [
    {
      init(realm) {
        realm.pub(addImportVisitor$, {
          priority: 100,
          testNode: 'paragraph',
          visitNode({ actions }) {
            actions.nextVisitor()
          }
        })
      }
    }
  ])
  expect(onError).toHaveBeenCalledOnce()
  expect(ref.current!.getMarkdown()).toBe(table)
})
