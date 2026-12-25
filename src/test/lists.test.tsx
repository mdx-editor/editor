import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item'
import { act, fireEvent, render } from '@testing-library/react'
import React from 'react'
import type * as Mdast from 'mdast'
import { describe, expect, it } from 'vite-plus/test'
import { INSERT_CHECK_LIST_COMMAND, $createListItemNode, $createListNode, $isListNode, $isListItemNode } from '@lexical/list'
import { $createTextNode, $getRoot, type LexicalEditor } from 'lexical'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { MDXEditor, realmPlugin, rootEditor$, type MDXEditorMethods } from '../'
import { listsPlugin } from '../plugins/lists'

// oxlint-disable-next-line typescript/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function roundTrip(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} plugins={[listsPlugin()]} />)
  return ref.current!.getMarkdown().trim()
}

function tree(markdown: string) {
  return JSON.parse(JSON.stringify(fromMarkdown(markdown), (key, value: unknown) => (key === 'position' ? undefined : value))) as Mdast.Root
}

function expectStableNestedList(markdown: string, start: number) {
  const once = roundTrip(markdown)
  const twice = roundTrip(once)
  expect(tree(twice)).toEqual(tree(once))
  const outer = tree(once).children[0] as Mdast.List
  expect(outer.children).toHaveLength(1)
  const nested = outer.children[0].children[1] as Mdast.List
  expect(nested.type).toBe('list')
  expect(nested.start).toBe(start)
  expect(nested.children).toHaveLength(2)
}

describe('ordered list start (#471)', () => {
  it('keeps a start number above one', () => {
    expect(roundTrip('3. three\n4. four')).toBe('3. three\n4. four')
  })

  it('keeps a start number of zero', () => {
    expect(roundTrip('0. zero\n1. one')).toBe('0. zero\n1. one')
  })

  it('keeps a large start number', () => {
    expect(roundTrip('42. x')).toBe('42. x')
  })

  it('keeps the start number of a nested ordered list', () => {
    expectStableNestedList('1. a\n\n   5. b\n   6. c', 5)
  })

  it('keeps a nested ordered list that starts at zero', () => {
    expectStableNestedList('1. a\n\n   0. b\n   1. c', 0)
  })

  it('keeps a nested ordered list that starts at one', () => {
    expectStableNestedList('1. a\n   1. b\n   2. c', 1)
  })

  it('keeps lists that start at one unchanged', () => {
    expect(roundTrip('1. one\n2. two')).toBe('1. one\n2. two')
  })

  it('does not number bullet lists', () => {
    expect(roundTrip('* a\n* b')).toBe('* a\n* b')
  })

  it('does not number check lists', () => {
    expect(roundTrip('* [ ] a')).toBe('* [ ] a')
  })

  it('exports the start number of a list created in the editor', () => {
    let editor: LexicalEditor | null = null
    const captureEditor = realmPlugin({
      postInit(realm) {
        editor = realm.getValue(rootEditor$)
      }
    })
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown="" plugins={[listsPlugin(), captureEditor()]} />)
    act(() => {
      editor!.update(
        () => {
          const list = $createListNode('number', 7)
          const item = $createListItemNode()
          item.append($createTextNode('x'))
          list.append(item)
          $getRoot().clear().append(list)
        },
        { discrete: true }
      )
    })
    expect(ref.current!.getMarkdown().trim()).toBe('7. x')
  })
})

it.each([
  '* plain\n* [x] task',
  '* [ ] task\n* plain',
  '4. [x] task\n5. plain',
  '2. [ ] task\n3. [x] done',
  '1. parent\n\n   5. [x] task\n   6. plain'
])('keeps task membership and numbering in %s', (markdown) => {
  const parse = (source: string) =>
    fromMarkdown(source, { extensions: [gfmTaskListItem()], mdastExtensions: [gfmTaskListItemFromMarkdown()] })
  const result = roundTrip(roundTrip(markdown))
  expect(JSON.stringify(parse(result), (k, v: unknown) => (k === 'position' ? undefined : v))).toEqual(
    JSON.stringify(parse(markdown), (k, v: unknown) => (k === 'position' ? undefined : v))
  )
})
it('can toggle the task in a mixed list without changing its sibling', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { getByRole } = render(<MDXEditor ref={ref} markdown={'3. plain\n4. [ ] task'} plugins={[listsPlugin()]} />)
  await act(async () => {
    fireEvent.click(getByRole('checkbox'))
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe('3. plain\n4. [x] task')
})

it('keeps task state when editing ordered item text', () => {
  let editor!: LexicalEditor
  const ref = React.createRef<MDXEditorMethods>()
  render(
    <MDXEditor
      ref={ref}
      markdown={'5. [x] first\n6. second'}
      plugins={[
        listsPlugin(),
        {
          postInit: (r) => {
            editor = r.getValue(rootEditor$)!
          }
        }
      ]}
    />
  )
  act(() => {
    editor.update(
      () => {
        const list = $getRoot().getFirstChild()
        if (!$isListNode(list)) throw Error('Missing list')
        const text = list.getFirstChild()?.getLatest()
        if (!$isListItemNode(text)) throw Error('Missing item')
        text.getFirstChildOrThrow().insertBefore($createTextNode('prefix '))
        text.append($createTextNode(' edited'))
      },
      { discrete: true }
    )
  })
  expect(ref.current!.getMarkdown()).toBe('5. [x] prefix first edited\n6. second')
})

it('transfers mixed task state when the whole list becomes a checklist', async () => {
  let editor!: LexicalEditor
  const ref = React.createRef<MDXEditorMethods>()
  const { getAllByRole } = render(
    <MDXEditor
      ref={ref}
      markdown={'* [x] first\n* second'}
      plugins={[
        listsPlugin(),
        {
          postInit: (r) => {
            editor = r.getValue(rootEditor$)!
          }
        }
      ]}
    />
  )
  await act(async () => {
    editor.update(
      () => {
        $getRoot().getFirstDescendant()?.insertBefore($createTextNode('prefix ')).selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.dispatchCommand(INSERT_CHECK_LIST_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(getAllByRole('checkbox')).toHaveLength(2)
  expect(ref.current!.getMarkdown()).toBe('* [x] prefix first\n* [ ] second')
})
