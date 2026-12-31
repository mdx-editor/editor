import { $getRoot, getNearestEditorFromDOMNode, SKIP_DOM_SELECTION_TAG } from 'lexical'
import { act, render } from '@testing-library/react'
import * as fc from 'fast-check'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmTableFromMarkdown } from 'mdast-util-gfm-table'
import { gfmTable } from 'micromark-extension-gfm-table'
import { highlightMarkFromMarkdown } from 'mdast-util-highlight-mark'
import { highlightMark } from 'micromark-extension-highlight-mark'
import { gfmStrikethroughFromMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import React from 'react'
import { expect, it, vi } from 'vite-plus/test'
import { MDXEditor, type MDXEditorMethods, headingsPlugin, imagePlugin, linkPlugin, quotePlugin, tablePlugin, codeBlockPlugin } from '../'
import { propertyOptions, propertyTestOptions } from './property'

// jsdom never resolves image loads. The image nodes still go through both visitors.
vi.mock('../plugins/image/ImageEditor', () => ({ ImageEditor: () => null }))

function tree(markdown: string) {
  const root = fromMarkdown(markdown, {
    extensions: [gfmTable(), highlightMark(), gfmStrikethrough()],
    mdastExtensions: [gfmTableFromMarkdown(), highlightMarkFromMarkdown, gfmStrikethroughFromMarkdown()]
  })
  return JSON.stringify(root, (key, value: unknown) => (key === 'position' ? undefined : value))
}

function roundTrip(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      onError={({ error }) => {
        throw new Error(error)
      }}
      plugins={[
        headingsPlugin(),
        imagePlugin(),
        linkPlugin(),
        quotePlugin(),
        tablePlugin(),
        codeBlockPlugin({ codeBlockEditorDescriptors: [{ priority: 0, match: () => true, Editor: () => null }] })
      ]}
    />
  )
  return ref.current!.getMarkdown()
}

it('preserves mixed Markdown blocks and inline content across repeated imports', propertyTestOptions, async () => {
  const inline = fc.constantFrom(
    'plain',
    '**bold**',
    '*italic*',
    '***both***',
    '~~old~~',
    '==new==',
    '中文',
    'a & b',
    '`x * y`',
    '[**read** more](/help?a=b&c=d "Help")',
    '![photo](/photo.png)',
    '[![alt](/pic.png)](/full)',
    'a\\|b'
  )
  const line = fc.array(inline, { minLength: 1, maxLength: 5 }).map((parts) => parts.join(' '))
  const block = fc.oneof(
    line,
    line.map((text) => '## ' + text),
    line.map((text) => '> ' + text),
    fc.tuple(line, line).map(([a, b]) => `| Name | Info |\n| :--- | ---: |\n| ${a} | ${b} |`),
    line.map((text) => '```js\n' + text + '\n```')
  )
  await fc.assert(
    fc.property(fc.array(block, { minLength: 1, maxLength: 4 }), (blocks) => {
      const input = blocks.join('\n\n')
      const once = roundTrip(input)
      expect(tree(once)).toEqual(tree(input))
      expect(roundTrip(once)).toBe(once)
    }),
    propertyOptions
  )
})

it.each([
  ['~~&nbsp;old~~', '\u00a0~~old~~'],
  ['==new&nbsp;==', '==new==\u00a0'],
  ['**&nbsp;bold**', '\u00a0**bold**'],
  [' \t\u00a0plain\u00a0\n', '\u00a0plain\u00a0']
])('keeps nonbreaking spaces in %s', (input, expected) => {
  expect(roundTrip(input)).toBe(expected)
  expect(roundTrip(expected)).toBe(expected)
})

it('allows setMarkdown to change only the nonbreaking spaces at document edges', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown="text" />)
  await act(async () => {
    ref.current!.setMarkdown('\u00a0text\u00a0')
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe('\u00a0text\u00a0')
})

it.each([
  ['highlight', 'first second', 0, 6, '==first== second'],
  ['highlight', 'foo\u00a0bar', 3, 7, 'foo\u00a0==bar=='],
  ['bold', 'foo\u00a0bar', 3, 7, 'foo\u00a0**bar**'],
  ['italic', 'foo\u00a0bar', 3, 7, 'foo\u00a0*bar*']
] as const)('preserves %s with spaces in %s', (format, input, start, end, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown={input} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]'))!
  act(() => {
    editor.update(
      () => {
        const [text] = $getRoot().getAllTextNodes()
        text.select(start, end).formatText(format)
      },
      { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
  expect(roundTrip(expected)).toBe(expected)
})
