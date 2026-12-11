import React from 'react'
import { describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { createEditor } from 'lexical'
import { MDXEditor, MDXEditorMethods, UnsafeHTMLTag } from '../'
import { isHtmlTagRenderable, isSafeUrl, registerAllowedUnsafeHtmlTags, sanitizeHtmlAttributes } from '../plugins/core/htmlSanitization'

// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function renderEditor(markdown: string, allowedUnsafeHtmlTags?: UnsafeHTMLTag[]) {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} allowedUnsafeHtmlTags={allowedUnsafeHtmlTags} />)
  return {
    html: ref.current?.getContentEditableHTML() ?? '',
    markdown: ref.current?.getMarkdown() ?? ''
  }
}

describe('isSafeUrl', () => {
  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    '\tjava\nscript:alert(1)',
    '\u0001javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)'
  ])('rejects %j', (url) => {
    expect(isSafeUrl(url)).toBe(false)
  })

  it.each([
    'https://example.com',
    'http://example.com',
    '//example.com/x',
    '/path',
    'page.html',
    '#anchor',
    '?q=1',
    'mailto:a@example.com',
    'tel:+1'
  ])('accepts %j', (url) => {
    expect(isSafeUrl(url)).toBe(true)
  })
})

describe('sanitizeHtmlAttributes', () => {
  it('removes event handlers, srcdoc and unsafe URLs, and keeps the rest', () => {
    expect(
      sanitizeHtmlAttributes([
        { type: 'mdxJsxAttribute', name: 'onMouseOver', value: 'x()' },
        { type: 'mdxJsxAttribute', name: 'srcdoc', value: '<script></script>' },
        { type: 'mdxJsxAttribute', name: 'href', value: 'javascript:x()' },
        { type: 'mdxJsxAttribute', name: 'formaction', value: 'javascript:x()' },
        { type: 'mdxJsxAttribute', name: 'src', value: 'https://example.com/a' },
        { type: 'mdxJsxAttribute', name: 'class', value: 'a' },
        { type: 'mdxJsxAttribute', name: 'open', value: null },
        { type: 'mdxJsxAttribute', name: 'title', value: { type: 'mdxJsxAttributeValueExpression', value: '"t"' } },
        { type: 'mdxJsxExpressionAttribute', value: '...props' }
      ])
    ).toEqual([
      { name: 'src', value: 'https://example.com/a' },
      { name: 'class', value: 'a' },
      { name: 'open', value: '' }
    ])
  })
})

describe('isHtmlTagRenderable', () => {
  it('ignores case and rejects tags outside the known HTML tags', () => {
    const editor = createEditor()
    registerAllowedUnsafeHtmlTags(editor, [])

    expect(isHtmlTagRenderable('DIV', editor)).toBe(true)
    expect(isHtmlTagRenderable('IFRAME', editor)).toBe(false)
    expect(isHtmlTagRenderable('frame', editor)).toBe(false)
  })

  it('applies the root allow list to nested editors', () => {
    const root = createEditor()
    registerAllowedUnsafeHtmlTags(root, ['iframe'])
    const nested = createEditor({ parentEditor: root })

    expect(isHtmlTagRenderable('iframe', nested)).toBe(true)
    expect(isHtmlTagRenderable('script', nested)).toBe(false)
    expect(isHtmlTagRenderable('iframe', createEditor())).toBe(false)
  })
})

describe('generic HTML rendering', () => {
  it('drops unsafe attributes from the view and keeps them in the markdown', () => {
    const source = '<div onmouseover="window.__x=1" class="box">hover</div>\n\n<a href="javascript:window.__y=1">link</a>'
    const { html, markdown } = renderEditor(source)

    expect(html).toContain('class="box"')
    expect(html).not.toContain('onmouseover')
    expect(html).not.toContain('javascript:')
    expect(markdown).toContain('onmouseover="window.__x=1"')
    expect(markdown).toContain('href="javascript:window.__y=1"')
  })

  it.each(['script', 'iframe', 'object', 'embed', 'base', 'meta', 'link', 'style'])(
    'renders <%s> as an inert placeholder by default',
    (tag) => {
      const { html, markdown } = renderEditor(`<${tag} src="https://example.com/x"></${tag}>`)

      expect(html).toContain(`data-mdx-blocked-tag="${tag}"`)
      expect(html).not.toContain(`<${tag}`)
      expect(markdown).toContain(`<${tag} src="https://example.com/x"`)
    }
  )

  it('renders an allowed unsafe tag, still without unsafe attributes', () => {
    const { html } = renderEditor(
      '<iframe src="https://example.com/embed"></iframe>\n\n<iframe src="javascript:parent.__x=1" srcdoc="<b>x</b>"></iframe>',
      ['iframe']
    )

    expect(html).toContain('<iframe src="https://example.com/embed"')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('srcdoc')
  })
})
