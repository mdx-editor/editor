import { act, fireEvent, render } from '@testing-library/react'
import React from 'react'
import { expect, it } from 'vite-plus/test'
import { $createTextNode, $getRoot, $getSelection, getNearestEditorFromDOMNode } from 'lexical'
import { headingsPlugin, linkPlugin, listsPlugin, MDXEditor, type MDXEditorMethods } from '../'

// Each | in the Markdown is an end of the selection.
function setup(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown={markdown} plugins={[headingsPlugin(), linkPlugin(), listsPlugin()]} />)
  const root = container.querySelector<HTMLElement>('[contenteditable=true]')!
  const editor = getNearestEditorFromDOMNode(root)!
  const update = (fn: () => void) => {
    act(() => {
      editor.update(fn, { discrete: true, tag: 'skip-dom-selection' })
    })
  }
  update(() => {
    const ends = $getRoot()
      .getAllTextNodes()
      .flatMap((text) => {
        const [before, ...rest] = text.getTextContent().split('|')
        if (rest.length > 0) text.setTextContent(before + rest.join(''))
        return rest.map((_, i) => ({ text, offset: before.length + rest.slice(0, i).join('').length }))
      })
    const [anchor, focus = anchor] = ends
    const selection = anchor.text.select(anchor.offset, anchor.offset)
    selection.focus.set(focus.text.getKey(), focus.offset, 'text')
  })
  return {
    getMarkdown: () => ref.current!.getMarkdown(),
    pressEnter: (shiftKey = false) => {
      act(() => {
        fireEvent.keyDown(root, { key: 'Enter', keyCode: 13, shiftKey })
      })
      update(() => undefined)
    },
    update
  }
}

it.each([
  ['the only element of a paragraph', '<p>Lorem| ipsum</p>', '<p>Lorem</p>\n\n<p> ipsum</p>'],
  ['formatted text', 'a <kbd>b **c|d** e</kbd> f', 'a <kbd>b **c**</kbd>\n\n<kbd>**d** e</kbd> f'],
  [
    'nested elements',
    'a <span class="x"><kbd>b|c</kbd> d</span>',
    'a <span class="x"><kbd>b</kbd></span>\n\n<span class="x"><kbd>c</kbd> d</span>'
  ],
  ['a link', 'a <kbd>b [c|d](/u) e</kbd>', 'a <kbd>b [c](/u)</kbd>\n\n<kbd>[d](/u) e</kbd>'],
  ['an element in a link', 'a [b <kbd>c|d</kbd> e](/u)', 'a [b <kbd>c</kbd>](/u)\n\n[<kbd>d</kbd> e](/u)'],
  ['a heading', '# a <kbd>b|c</kbd> d', '# a <kbd>b</kbd>\n\n# <kbd>c</kbd> d'],
  ['a list item', '* a <kbd>b|c</kbd> d', '* a <kbd>b</kbd>\n* <kbd>c</kbd> d'],
  ['an HTML list item', '<ul>\n<li>a|b</li>\n<li>c</li>\n</ul>', '<ul>\n  <li>a</li>\n\n  <li>b</li>\n  <li>c</li>\n</ul>'],
  ['an element with an id', 'a <span id="x" class="y">b|c</span>', 'a <span id="x" class="y">b</span>\n\n<span class="y">c</span>'],
  ['selected text', 'a <kbd>b|c|d</kbd> e', 'a <kbd>b</kbd>\n\n<kbd>d</kbd> e']
])('splits inline HTML on Enter: %s', (_, markdown, expected) => {
  const { getMarkdown, pressEnter } = setup(markdown)
  pressEnter()
  expect(getMarkdown()).toBe(expected)
})

it.each([
  ['[<kbd>he|re</kbd>](/doc)', '[<kbd>he</kbd>](/doc)\n\nxyz[<kbd>re</kbd>](/doc)'],
  ['a [b <kbd>c|d</kbd> e](/u)', 'a [b <kbd>c</kbd>](/u)\n\nxyz[<kbd>d</kbd> e](/u)'],
  ['[<span><kbd>he|re</kbd></span>](/doc)', '[<span><kbd>he</kbd></span>](/doc)\n\nxyz[<span><kbd>re</kbd></span>](/doc)']
])('types before the new link after splitting %s', (markdown, expected) => {
  const { getMarkdown, pressEnter, update } = setup(markdown)
  pressEnter()
  update(() => {
    $getSelection()!.insertText('xyz')
  })
  expect(getMarkdown()).toBe(expected)
})

it('keeps typing inside an inline tag that starts partway through a link', () => {
  const { getMarkdown, update } = setup('[a<kbd>|b</kbd>](/doc)')
  update(() => {
    $getSelection()!.insertText('xyz')
  })
  expect(getMarkdown()).toBe('[a<kbd>xyzb</kbd>](/doc)')
})

it.each([
  ['start', 'a <kbd>|bc</kbd> d', 'a&#x20;\n\n<kbd>Xbc</kbd> d'],
  ['end', 'a <kbd>bc|</kbd> d', 'a <kbd>bc</kbd>\n\nX d']
])('leaves no empty element when Enter is pressed at the %s', (_, markdown, expected) => {
  const { getMarkdown, pressEnter, update } = setup(markdown)
  pressEnter()
  update(() => {
    $getSelection()!.insertText('X')
  })
  expect(getMarkdown()).toBe(expected)
})

it.each([
  ['a table', '<table><tr><td>a|b</td><td>c</td></tr></table>', '<table><tr><td>ab</td><td>c</td></tr></table>\n\nX'],
  [
    'an element in a table',
    '<table><tr><td><kbd>a|b</kbd></td><td>c</td></tr></table>',
    '<table><tr><td><kbd>ab</kbd></td><td>c</td></tr></table>\n\nX'
  ],
  ['a list', '<ul><li>a|b</li><li>c</li></ul>', '<ul><li>ab</li><li>c</li></ul>\n\nX'],
  ['details', '<details><summary>a|b</summary> c</details>', '<details><summary>ab</summary> c</details>\n\nX'],
  [
    'the summary of multi-line details',
    '<details>\n<summary>a|b</summary>\nc\n</details>',
    '<details>\n  <summary>ab</summary>\n\n  X\n  c\n</details>'
  ],
  [
    'a figure',
    '<figure><span>a</span><figcaption>b|c</figcaption></figure>',
    '<figure><span>a</span><figcaption>bc</figcaption></figure>\n\nX'
  ]
])('does not split HTML structure on Enter: %s', (_, markdown, expected) => {
  const { getMarkdown, pressEnter, update } = setup(markdown)
  pressEnter()
  update(() => {
    $getSelection()!.insertText('X')
  })
  expect(getMarkdown()).toBe(expected)
})

it.each([
  ['plain text', '* |ab|\n* c', '*\n* X\n* c'],
  ['inline HTML', '* <kbd>|ab|</kbd>\n* c', '*\n* <kbd>X</kbd>\n* c']
])('stays in the list when Enter replaces the whole item: %s', (_, markdown, expected) => {
  const { getMarkdown, pressEnter, update } = setup(markdown)
  pressEnter()
  update(() => {
    $getSelection()!.insertText('X')
  })
  expect(getMarkdown()).toBe(expected)
})

it('keeps a line break or pasted text inside inline HTML', () => {
  const { getMarkdown, pressEnter, update } = setup('a <kbd>b|c</kbd> d')
  pressEnter(true)
  update(() => {
    $getSelection()!.insertNodes([$createTextNode('X')])
  })
  expect(getMarkdown()).toBe('a <kbd>b\\\nXc</kbd> d')
})
