import React from 'react'
import type { Text } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { defaultHandlers, toMarkdown, type Unsafe } from 'mdast-util-to-markdown'
import { ampersandSafeLinkToMarkdown } from '../plugins/link/ampersandSafeLinkToMarkdown'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vite-plus/test'
import { MDXEditor, type MDXEditorMethods, linkPlugin } from '../'

describe('link export', () => {
  it('reuses destination rules across links and restores the original rules between them', () => {
    const markdown = '[one](https://a.com/?a=1&b=2) and [two](https://b.com/?c=3&d=4) then [three](https://c.com/)'
    const rules = new Map<string, Unsafe[]>()
    const result = toMarkdown(fromMarkdown(markdown), {
      extensions: [ampersandSafeLinkToMarkdown],
      handlers: {
        text(node: Text, parent, state, info) {
          rules.set(node.value, state.unsafe)
          return defaultHandlers.text(node, parent, state, info)
        }
      }
    })
    expect(result.trim()).toBe(markdown)
    expect(rules.size).toBe(5)
    expect(rules.get('one')).toBe(rules.get('two'))
    expect(rules.get(' and ')).toBe(rules.get(' then '))
    expect(rules.get(' and ')).toBe(rules.get('three'))
  })

  it('does not escape ampersands in link urls', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown="[youtube](https://www.youtube.com/watch?v=YGjjxOVw0dQ&t=4s)" plugins={[linkPlugin()]} />)
    expect(ref.current?.getMarkdown().trim()).toEqual('[youtube](https://www.youtube.com/watch?v=YGjjxOVw0dQ&t=4s)')
  })

  it('keeps escaping an ampersand that would form a character reference', () => {
    const markdown = '[a](https://x.com/?a=1\\&amp;b=2)'
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={markdown} plugins={[linkPlugin()]} />)
    expect(ref.current?.getMarkdown().trim()).toEqual(markdown)
  })

  it.each([
    ['[a](https://x.com/?a=1&amp;b=2)'],
    ['[a](https://x.com/?a=1&#38;b=2)'],
    ['[a](https://x.com/?a=1&b=2&c=3)'],
    ['[a & b](https://x.com/)']
  ])('round-trips %s', (markdown) => {
    const ref = React.createRef<MDXEditorMethods>()
    const first = render(<MDXEditor ref={ref} markdown={markdown} plugins={[linkPlugin()]} />)
    const exported = ref.current!.getMarkdown().trim()
    first.unmount()
    const second = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={second} markdown={exported} plugins={[linkPlugin()]} />)
    expect(second.current!.getMarkdown().trim()).toEqual(exported)
  })
})
