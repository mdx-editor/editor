import { propertyOptions, propertyTestOptions } from './property'
import * as fc from 'fast-check'
import { $insertDataTransferForRichText } from '@lexical/clipboard'
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { gfmTaskListItemFromMarkdown } from 'mdast-util-gfm-task-list-item'
import { act, fireEvent, render } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import {
  REMOVE_LIST_COMMAND,
  INSERT_CHECK_LIST_COMMAND,
  $createListItemNode,
  $createListNode,
  $isListNode,
  $isListItemNode
} from '@lexical/list'
import {
  $createTextNode,
  $getRoot,
  $getSelection,
  $isTextNode,
  $isElementNode,
  FOCUS_COMMAND,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { addImportVisitor$, maxLengthPlugin, MDXEditor, realmPlugin, rootEditor$, type MDXEditorMethods, type Realm } from '../'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { directivesPlugin } from '../plugins/directives'
import { applyListType$, listsPlugin } from '../plugins/lists'
import { quotePlugin } from '../plugins/quote'
import { codeBlockPlugin } from '../plugins/codeblock'
import { tablePlugin } from '../plugins/table'

function roundTrip(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} plugins={[listsPlugin()]} />)
  return ref.current!.getMarkdown().trim()
}

function tree(markdown: string, ignoreSpread = false) {
  const root = fromMarkdown(markdown, { extensions: [gfmTaskListItem()], mdastExtensions: [gfmTaskListItemFromMarkdown()] })
  return JSON.stringify(root, (key, value: unknown) => (key === 'position' || (ignoreSpread && key === 'spread') ? undefined : value))
}

function expectStableNestedList(markdown: string, start: number) {
  const once = roundTrip(markdown)
  const twice = roundTrip(once)
  expect(tree(twice)).toEqual(tree(once))
  const outer = fromMarkdown(once).children[0]
  if (outer.type !== 'list') throw new Error('Expected an outer list')
  expect(outer.children).toHaveLength(1)
  const nested = outer.children[0].children[1]
  if (nested.type !== 'list') throw new Error('Expected a nested list')
  expect(nested.start).toBe(start)
  expect(nested.children).toHaveLength(2)
}

describe('ordered list start (#471)', () => {
  it('reads a linear number of sibling nodes when importing many numbering restarts', async () => {
    const count = 100
    const markdown = Array.from({ length: count }, (_, i) => '1' + (i % 2 ? ')' : '.') + ' item').join('\n\n')
    let reads = 0
    const ref = React.createRef<MDXEditorMethods>()
    render(
      <MDXEditor
        ref={ref}
        markdown={markdown}
        plugins={[
          listsPlugin(),
          {
            init(realm) {
              realm.pub(addImportVisitor$, {
                priority: 1000,
                testNode: 'root',
                visitNode({ mdastNode, actions }) {
                  if (mdastNode.type !== 'root') throw new Error('Expected root')
                  mdastNode.children = new Proxy(mdastNode.children, {
                    get(target, key, receiver) {
                      if (typeof key === 'string' && /^\d+$/.test(key)) reads++
                      return Reflect.get(target, key, receiver)
                    }
                  })
                  actions.nextVisitor()
                }
              })
            }
          }
        ]}
      />
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown().trim()).toBe(markdown)
    expect(reads).toBeGreaterThanOrEqual(count)
    expect(reads).toBeLessThan(count * 5)
  })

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
  expect(tree(roundTrip(roundTrip(markdown)))).toEqual(tree(markdown))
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

it.each([
  ['1. [x] first', 8, '!'],
  ['* [x] first', 8, '!'],
  ['1. [x] first', 6, ''],
  ['* [x] first\n* plain', 15, '!']
] as const)('protects task text for %s at limit %i', (markdown, limit, suffix) => {
  const ref = React.createRef<MDXEditorMethods>()
  let editor!: LexicalEditor
  render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        listsPlugin(),
        maxLengthPlugin(limit),
        {
          postInit(r) {
            editor = r.getValue(rootEditor$)!
          }
        }
      ]}
    />
  )
  act(() => {
    editor.update(
      () => {
        const list = $getRoot().getFirstChildOrThrow()
        if (!$isElementNode(list)) throw Error('Missing list')
        const item = list.getFirstChild()
        if (!$isListItemNode(item)) throw Error('Missing item')
        const text = item.getLastChild()
        if (!$isTextNode(text)) throw Error('Missing task text')
        text.selectEnd().insertText('!')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(markdown.replace('first', 'first' + suffix))
})

function pasteHtml(html: string) {
  const ref = React.createRef<MDXEditorMethods>()
  let editor!: LexicalEditor
  const captureEditor = {
    postInit(r: Realm) {
      editor = r.getValue(rootEditor$)!
    }
  }
  render(<MDXEditor ref={ref} markdown="" plugins={[listsPlugin(), captureEditor]} />)
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- jsdom has no DataTransfer. The paste handler reads only these fields.
  const data = { types: ['text/html'], getData: (type: string) => (type === 'text/html' ? html : '') } as unknown as DataTransfer
  act(() => {
    editor.update(
      () => {
        $insertDataTransferForRichText(data, $getRoot().selectEnd(), editor)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  return ref.current!.getMarkdown().trim()
}

function $checklistItems() {
  const list = $getRoot().getFirstChild()
  if (!$isListNode(list)) throw new Error('Expected a list')
  return [list.getListType(), ...list.getChildren().map((item) => $isListItemNode(item) && [item.getChecked(), item.getTextContent()])]
}

describe('empty checklist items', () => {
  it.each([
    ['first', ['', 'milk'], '* [ ] &#x20;\n* [ ] milk'],
    ['last', ['milk', ''], '* [ ] milk\n* [ ] &#x20;'],
    ['only', [''], '* [ ] &#x20;']
  ])('keeps the checklist when the %s item is empty', (_, texts, expected) => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container, unmount } = render(<MDXEditor ref={ref} markdown="text" plugins={[listsPlugin()]} />)
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]'))!
    act(() => {
      editor.update(
        () => {
          const items = texts.map((text) => $createListItemNode(false).append(...(text ? [$createTextNode(text)] : [])))
          $getRoot()
            .clear()
            .append($createListNode('check').append(...items))
        },
        { discrete: true }
      )
    })
    const saved = ref.current!.getMarkdown()
    expect(saved).toBe(expected)
    unmount()

    const reopened = render(<MDXEditor markdown={saved} plugins={[listsPlugin()]} />)
    const reopenedEditor = getNearestEditorFromDOMNode(reopened.container.querySelector('[contenteditable=true]'))!
    expect(reopenedEditor.read($checklistItems)).toEqual(['check', ...texts.map((text) => [false, text])])
  })

  it.each([
    '* [x] &#x20;\n  * [ ] nested',
    '* plain\n* [x] &#x20;',
    '* [ ] a\n* [x] b',
    '*\n* plain',
    '* [ ] &#x20;\n\n  second paragraph'
  ])('round-trips %s', (markdown) => {
    expect(roundTrip(markdown)).toBe(markdown)
  })

  it.each([
    ['code block', '* [ ] &#x20;\n  ```js\n  a\n  ```'],
    ['quote', '* [ ] &#x20;\n  > quote']
  ])('keeps the checkbox before a %s', (_, markdown) => {
    const ref = React.createRef<MDXEditorMethods>()
    const codeBlocks = codeBlockPlugin({ codeBlockEditorDescriptors: [{ priority: 1, match: () => true, Editor: () => null }] })
    render(<MDXEditor ref={ref} markdown={markdown} plugins={[listsPlugin(), quotePlugin(), codeBlocks]} />)
    expect(ref.current!.getMarkdown().trim()).toBe(markdown)
  })
})

describe('lists that skip a level (#178)', () => {
  it.each([
    ['bullets', '<ul><li>a</li><ul><ul><li>b</li></ul></ul><li>c</li></ul>', '* a\n  * b\n* c'],
    ['numbers', '<ol><li>a</li><ol><ol><li>b</li><li>c</li></ol></ol><li>d</li></ol>', '1. a\n   1. b\n   2. c\n2. d'],
    ['numbers under bullets', '<ul><li>a</li><ul><ol><li>b</li><li>c</li></ol></ul></ul>', '* a\n  1. b\n  2. c'],
    ['numbers before a bullet', '<ul><li>a</li><ul><ol><li>b</li><li>c</li></ol><li>d</li></ul></ul>', '* a\n  1. b\n  2. c\n  * d'],
    ['numbers that start at 5', '<ul><li>a</li><ul><ol start="5"><li>b</li></ol></ul></ul>', '* a\n\n  5. b'],
    ['restarted numbers', '<ol><ol start="5"><li>five</li></ol><li>one</li></ol>', '5. five\n\n1) one'],
    ['continued numbers', '<ol start="6"><ol start="5"><li>five</li></ol><li>six</li></ol>', '5. five\n6. six'],
    ['bullets before a number', '<ol><ul><li>a</li><li>b</li></ul><li>c</li></ol>', '* a\n* b\n\n1. c'],
    ['numbers after another nested list', '<ul><li>a</li><ul><li>b</li></ul><ol><ol><li>c</li></ol></ol></ul>', '* a\n  * b\n  1. c'],
    ['a deeper start', '<ul><ul><ul><li>a</li></ul><li>b</li></ul><li>c</li></ul>', '* a\n* b\n* c']
  ])('keeps the text and markers of pasted %s', (_, html, markdown) => {
    expect(pasteHtml(html)).toBe(markdown)
    expect(roundTrip(markdown)).toBe(markdown)
  })
})

describe('paragraph after a nested list', () => {
  it.each([
    '* Pack bags\n  * Passport\n\n  Leave by 8',
    '1. Pack bags\n   1. Passport\n\n   Leave by 8',
    '* [ ] Pack bags\n  * [x] Passport\n\n  Leave by 8',
    '* * Passport\n\n  Leave by 8',
    '* Pack bags\n  * Passport\n\n  Leave by 8\n  * Taxi\n\n  Finish\n* Next'
  ])('keeps blocks in reading order in %j', (markdown) => {
    const once = roundTrip(markdown)
    expect(tree(once, true)).toEqual(tree(markdown, true))
    expect(roundTrip(once)).toBe(once)
  })

  it('keeps continuation text when editing it and removing list formatting', async () => {
    let editor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(
      <MDXEditor
        ref={ref}
        markdown={'4. Pack bags\n   1. Passport\n\n   Leave by 8\n5. Next'}
        plugins={[
          listsPlugin(),
          {
            postInit(r) {
              editor = r.getValue(rootEditor$)!
            }
          }
        ]}
      />
    )
    const editable = container.querySelector('[contenteditable=true]')!
    expect(editable.textContent).toBe('Pack bagsPassportLeave by 8Next')
    expect(editable.querySelector('[data-mdx-continuation]')?.textContent).toBe('Leave by 8')
    expect(editable.querySelector(':scope > ol > li:last-child')?.getAttribute('value')).toBe('5')
    act(() => {
      editor.update(
        () => {
          const text = $getRoot()
            .getAllTextNodes()
            .find((node) => node.getTextContent() === 'Leave by 8')!
          text.selectEnd().insertText('!')
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
    expect(ref.current!.getMarkdown()).toContain('Leave by 8!\n5. Next')
    await act(async () => {
      editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined)
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('Pack bags\n\nPassport\n\nLeave by 8!\n\nNext')
  })

  it('does not turn a task continuation into a new checkbox', () => {
    const { getAllByRole } = render(
      <MDXEditor markdown={'* [ ] Pack\n  * [x] Passport\n\n  Leave\n* [ ] Arrive'} plugins={[listsPlugin()]} />
    )
    expect(getAllByRole('checkbox')).toHaveLength(3)
  })

  it('does not add blank lines when inserting Markdown into an empty item', async () => {
    const ref = React.createRef<MDXEditorMethods>()
    let editor!: LexicalEditor
    const captureEditor = {
      postInit(r: Realm) {
        editor = r.getValue(rootEditor$)!
      }
    }
    const { getByText } = render(<MDXEditor ref={ref} markdown="* a" plugins={[listsPlugin(), captureEditor]} />)
    await act(async () => {
      editor.update(
        () => {
          const item = $getRoot().getFirstDescendant()?.getParent()
          if (!$isListItemNode(item)) throw Error('Missing item')
          item.selectEnd().insertParagraph()
        },
        { discrete: true }
      )
      ref.current!.insertMarkdown('one\n\n* x\n\ntwo')
      await Promise.resolve()
    })
    expect(getByText('two').parentElement!.querySelector('br')).toBeNull()
  })
})

const tabPlugins = () => [listsPlugin(), quotePlugin(), directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })]

function findText(text: string) {
  return $getRoot()
    .getAllTextNodes()
    .find((node) => node.getTextContent() === text)!
}

async function pressTab(editor: LexicalEditor, anchor: string, focus: string) {
  await act(async () => {
    editor.update(
      () => {
        const selection = findText(anchor).selectStart()
        if (focus !== anchor) selection.focus.set(findText(focus).getKey(), 1, 'text')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    for (let press = 0; press < 3; press++) fireEvent.keyDown(editor.getRootElement()!, { key: 'Tab' })
    await Promise.resolve()
  })
}

function indents(editor: LexicalEditor) {
  return editor.getEditorState().read(() =>
    $getRoot()
      .getAllTextNodes()
      .map((node) => node.getTextContent() + node.getParentOrThrow().getIndent())
      .join(' ')
  )
}

describe('Tab in a list (#303)', () => {
  it.each([
    ['an item', '* a\n* b', 'b', 'b', 'a0 b1'],
    ['a checklist item', '* [ ] a\n* [x] b', 'b', 'b', 'a0 b1'],
    ['an item in a quote', '> * a\n> * b', 'b', 'b', 'a0 b1'],
    ['a parent and its nested items', '* a\n* b\n  * c\n    * d\n  * e', 'b', 'e', 'a0 b1 c2 d3 e2'],
    ['a parent with bullets and numbers under it', '* a\n* b\n  * c\n  1. d', 'b', 'd', 'a0 b0 c1 d1'],
    ['a parent and its nested item, selected backward', '* a\n* b\n  * c', 'c', 'b', 'a0 b1 c2'],
    ['the first item', '* a\n* b', 'a', 'a', 'a0 b0'],
    ['the first nested item', '* a\n  * b\n  * c', 'b', 'b', 'a0 b1 c1'],
    ['a whole list', '* a\n* b\n  * c', 'a', 'c', 'a0 b0 c1'],
    ['a paragraph and the list below it', 'p\n\n* a\n* b', 'p', 'b', 'p0 a0 b0'],
    ['a list and the paragraph above it, selected backward', 'p\n\n* a\n* b', 'b', 'p', 'p0 a0 b0'],
    ['the end of one list and the start of the next', '* a\n* b\n\n1. c', 'b', 'c', 'a0 b0 c0'],
    ['the end of one nested list and the start of the next', '* a\n  1. b\n  2. c\n  * d', 'c', 'd', 'a0 b1 c1 d1']
  ])('shows only the indent that is saved for %s', async (_, markdown, anchor, focus, expected) => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(<MDXEditor ref={ref} markdown={markdown} plugins={tabPlugins()} />)
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]'))!
    await pressTab(editor, anchor, focus)
    expect(indents(editor)).toBe(expected)
    await act(async () => {
      const saved = ref.current!.getMarkdown()
      ref.current!.setMarkdown('')
      ref.current!.setMarkdown(saved)
      await Promise.resolve()
    })
    expect(indents(editor)).toBe(expected)
  })

  it('shows only the indent that is saved in a nested editor', async () => {
    const { container } = render(<MDXEditor markdown={':::note\n* a\n* b\n:::'} plugins={tabPlugins()} />)
    await act(async () => {
      await Promise.resolve()
    })
    const nested = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true] [contenteditable=true]'))!
    act(() => {
      nested.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'))
    })
    await pressTab(nested, 'b', 'b')
    expect(indents(nested)).toBe('a0 b1')
  })
})

function $findText(text: string) {
  return $getRoot()
    .getAllTextNodes()
    .find((node) => node.getTextContent() === text)!
}

function renderToggleEditor(markdown: string) {
  let realm!: Realm
  const ref = React.createRef<MDXEditorMethods>()
  const captureRealm = realmPlugin({
    postInit(r) {
      realm = r
    }
  })
  render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        ...tabPlugins(),
        tablePlugin(),
        codeBlockPlugin({ codeBlockEditorDescriptors: [{ priority: 1, match: () => true, Editor: () => null }] }),
        captureRealm()
      ]}
    />
  )
  return { realm, ref, editor: realm.getValue(rootEditor$)! }
}

async function toggleOff(markdown: string, from: string, to: string, offset = to.length, start = 0) {
  const { realm, ref, editor } = renderToggleEditor(markdown)
  await act(async () => {
    editor.update(
      () => {
        $findText(from).select(start, start).focus.set($findText(to).getKey(), offset, 'text')
      },
      { discrete: true }
    )
    realm.pub(applyListType$, '')
    await Promise.resolve()
  })
  return ref.current!.getMarkdown().trim()
}

describe('turning off the list format for some items (#31)', () => {
  it.each([
    [0, 2],
    [2, 0]
  ])('keeps the selection from child %i to %i from swallowing the following text', async (start, end) => {
    const { realm, ref, editor } = renderToggleEditor('* one\n* two\n\n  > quoted\n\n  after\n* three')
    await act(async () => {
      editor.update(
        () => {
          $findText('two').getParentOrThrow().select(start, end)
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
      realm.pub(applyListType$, '')
      await Promise.resolve()
      editor.update(
        () => {
          $getSelection()!.insertText('replacement')
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
    expect(ref.current!.getMarkdown()).toBe('* one\n\nreplacement\n\nafter\n\n* three')
  })

  it('keeps an item containing only a quote as a block', async () => {
    expect(await toggleOff('* one\n* > quoted\n* three', 'quoted', 'quoted')).toBe('* one\n\n> quoted\n\n* three')
  })

  it.each([
    ['a quote', '> quoted'],
    ['a code block', '```js\nexample\n```'],
    ['a table', '| header |\n| ------ |\n| cell   |'],
    ['an admonition', ':::note\ninside\n:::']
  ])('keeps %s separate from the surrounding text', async (_, block) => {
    const indented = block.replaceAll('\n', '\n  ')
    const markdown = `* one\n* two\n\n  ${indented}\n\n  after\n* three`
    expect(await toggleOff(markdown, 'two', 'two')).toBe(`* one\n\ntwo\n\n${block}\n\nafter\n\n* three`)
  })

  it.each([
    ['a middle item', '* a\n* b\n* c', 'b', 'b', '* a\n\nb\n\n* c'],
    ['the first item', '* a\n* b', 'a', 'a', 'a\n\n* b'],
    ['the last item', '* a\n* b', 'b', 'b', '* a\n\nb'],
    ['the only item', '* a', 'a', 'a', 'a'],
    ['several items', '* a\n* b\n* c\n* d', 'b', 'c', '* a\n\nb\n\nc\n\n* d'],
    ['every item', '* a\n* b', 'a', 'b', 'a\n\nb'],
    ['a checklist item', '* [ ] a\n* [x] b\n* [ ] c', 'b', 'b', '* [ ] a\n\nb\n\n* [ ] c'],
    ['a nested item', '* a\n  * b\n    * c\n* d', 'c', 'c', '* a\n  * b\n\nc\n\n* d'],
    ['an item in a quote', '> * a\n> * b', 'b', 'b', '> * a\n>\n> b'],
    ['an item and the paragraph below it', '* a\n* b\n\np', 'b', 'p', '* a\n\nb\n\np']
  ])('keeps the other items when %s is selected', async (_, markdown, from, to, expected) => {
    expect(await toggleOff(markdown, from, to)).toBe(expected)
  })

  it.each([
    ['a middle item', '5. a\n6. b\n7. c', 'b', 'b', '5. a\n\nb\n\n6. c'],
    ['several items', '5. a\n6. b\n7. c\n8. d', 'b', 'c', '5. a\n\nb\n\nc\n\n6. d'],
    ['a middle nested item', '* parent\n  1. a\n  2. b\n  3. c', 'b', 'b', '* parent\n  1. a\n\nb\n\n2. c'],
    ['a nested item', '1. a\n   1. b\n2. c\n3. d', 'b', 'b', '1. a\n\nb\n\n2. c\n3. d']
  ])('continues the numbering below %s', async (_, markdown, from, to, expected) => {
    expect(await toggleOff(markdown, from, to)).toBe(expected)
  })

  it('leaves out an item when the selection ends before its text', async () => {
    expect(await toggleOff('* a\n* b\n* c', 'b', 'c', 0)).toBe('* a\n\nb\n\n* c')
    expect(await toggleOff('* a\n* b\n* c', 'c', 'b', 0)).toBe('* a\n\nb\n\n* c')
  })

  it('continues numbering after a backward selection of several items', async () => {
    expect(await toggleOff('5. a\n6. b\n7. c\n8. d', 'c', 'b', 0, 1)).toBe('5. a\n\nb\n\nc\n\n6. d')
  })

  it.each([
    ['its own item', 'Pack', 'Pack\n\n1. Passport\n\nLeave\n\n4. Arrive'],
    ['the nested item above it', 'Passport', '4. Pack\n\nPassport\n\nLeave\n\n5. Arrive']
  ])('gives the paragraph after a nested list no marker when turning off %s', async (_, text, expected) => {
    expect(await toggleOff('4. Pack\n   1. Passport\n\n   Leave\n5. Arrive', text, text)).toBe(expected)
  })
})

function nest(markdown: string, markers: string[]) {
  return markers.reduceRight((child, marker, index) => {
    const parent = `${marker} parent${index}`
    if (!child) return parent
    const indent = ' '.repeat(marker.length + 1)
    return parent + '\n\n' + indent + child.replaceAll('\n', '\n' + indent)
  }, markdown)
}

function expectSameListContent(actual: string, expected: string) {
  expect(tree(actual, true)).toEqual(tree(expected, true))
  // MDAST records the start of each ordered list but drops the following numbers.
  expect(actual.match(/^ *\d+\. /gm)).toEqual(expected.match(/^ *\d+\. /gm))
}

describe('generated lists', () => {
  const format = fc.oneof(fc.constantFrom('bullet', 'task'), fc.integer({ min: 0, max: 20 }))
  const parents = fc.array(fc.constantFrom('*', '1.', '10.'), { maxLength: 2 })

  it('preserves nested structure, numbering and task state across Markdown round trips', propertyTestOptions, async () => {
    const size = { minLength: 1, maxLength: 6 }
    const tasks = fc.oneof(fc.array(fc.constant(''), size), fc.array(fc.constantFrom('', '[ ] ', '[x] '), size))
    await fc.assert(
      fc.property(format, parents, tasks, (kind, markers, items) => {
        const lines = items.map((task, i) => {
          const marker = typeof kind === 'number' ? `${kind + i}.` : '*'
          return `${marker} ${kind === 'task' && !task ? '[ ] ' : task}item${i}`
        })
        const input = nest(lines.join('\n'), markers)
        const once = roundTrip(input)
        expectSameListContent(once, input)
        expect(roundTrip(once)).toBe(once)
      }),
      propertyOptions
    )
  })

  it('unwraps only the selected items in either direction and preserves blocks', propertyTestOptions, async () => {
    const count = fc.integer({ min: 0, max: 3 })
    const range = fc.record({
      before: count,
      selected: fc.integer({ min: 1, max: 3 }),
      after: count,
      boundary: fc.boolean(),
      quote: fc.boolean()
    })
    await fc.assert(
      fc.property(format, parents, range, async (kind, markers, { before, selected, after, boundary, quote }) => {
        const end = before + selected
        const labels = Array.from({ length: end + after }, (_, i) => 'item' + i)
        const items = labels.map((label, i) => ({
          content: quote && i === before ? label + '\n\n> quoted\n\nafter' : label,
          task: kind === 'task' ? (i % 2 ? '[x] ' : '[ ] ') : ''
        }))
        function list(slice: typeof items, offset: number) {
          return slice
            .map(({ content, task }, i) => {
              const marker = typeof kind === 'number' ? `${kind + offset + i}.` : '*'
              return marker + ' ' + task + content.replaceAll('\n', '\n' + ' '.repeat(marker.length + 1))
            })
            .join('\n')
        }
        const input = nest(list(items, 0), markers)
        const expected = [
          nest(list(items.slice(0, before), 0), markers),
          ...items.slice(before, end).map((item) => item.content),
          list(items.slice(end), before)
        ]
          .filter(Boolean)
          .join('\n\n')
        const from = labels[before]
        const to = labels[boundary && after ? end : end - 1]
        const offset = boundary && after ? 0 : to.length
        const forward = await toggleOff(input, from, to, offset)
        expectSameListContent(forward, expected)
        expect(await toggleOff(input, to, from, 0, offset)).toBe(forward)
      }),
      propertyOptions
    )
  })
})
