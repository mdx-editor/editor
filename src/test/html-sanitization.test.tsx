import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { render } from '@testing-library/react'
import { createEditor } from 'lexical'
import { MDXEditor, MDXEditorMethods, jsxPlugin, UnsafeHTMLTag, imagePlugin } from '../'
import {
  isHtmlTagRenderable,
  isSafeUrl,
  registerAllowedUnsafeHtmlTags,
  sanitizeHtmlAttributes,
  sanitizeStyle
} from '../plugins/core/htmlSanitization'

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

function sanitizedAttributes(tag: string, attributes: [string, string][]) {
  return sanitizeHtmlAttributes(
    attributes.map(([name, value]) => ({ type: 'mdxJsxAttribute', name, value })),
    tag
  ).map(({ name, value }) => `${name}=${value}`)
}

function sanitizeControlType(tag: string, type: string) {
  return sanitizeHtmlAttributes([{ type: 'mdxJsxAttribute', name: 'type', value: type }], tag)
}

function sanitizeTarget(value: string) {
  return sanitizeHtmlAttributes([{ type: 'mdxJsxAttribute', name: 'target', value }], 'a')
}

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

  it('keeps only allowed attribute names', () => {
    expect(
      sanitizedAttributes('div', [
        ['id', 'hostForm'],
        ['name', 'getElementById'],
        ['data-action', 'click->x#y'],
        ['x-init', 'alert(1)'],
        ['hx-get', '/x'],
        ['for', 'hostButton'],
        ['form', 'hostForm'],
        ['formaction', 'https://example.com'],
        ['action', 'https://example.com'],
        ['ping', 'https://example.com'],
        ['aria-label', 'label'],
        ['colspan', '2']
      ])
    ).toEqual(['aria-label=label', 'colspan=2'])
  })

  it('keeps allowed form controls from acting on a host form', () => {
    expect(sanitizeControlType('button', 'submit')).toEqual([{ name: 'type', value: 'button' }])
    expect(sanitizeHtmlAttributes([], 'button')).toEqual([{ name: 'type', value: 'button' }])
    expect(sanitizeControlType('input', ' Submit ')).toEqual([{ name: 'type', value: 'button' }])
    expect(sanitizeControlType('input', 'image')).toEqual([{ name: 'type', value: 'button' }])
    expect(sanitizeControlType('input', 'checkbox')).toEqual([{ name: 'type', value: 'checkbox' }])
  })

  it('keeps only the _blank target', () => {
    expect(sanitizeTarget('_blank')).toHaveLength(1)
    expect(sanitizeTarget('hostFrame')).toEqual([])
    expect(sanitizeTarget('_top')).toEqual([])
  })
})

describe('sanitizeStyle', () => {
  it('keeps a style that only changes how the content looks', () => {
    expect(sanitizeStyle('color: red; font-weight: bold; text-align: center').dropped).toBe(false)
  })

  it.each([
    'position: fixed; top: 0; left: 0',
    'color: red; z-index: 10',
    'opacity: 0',
    'background-image: url(https://example.com/beacon)',
    'list-style-image: url("https://example.com/beacon")',
    '--custom: 1'
  ])('drops declarations from %j', (style) => {
    const { css, dropped } = sanitizeStyle(style)

    expect(dropped).toBe(true)
    expect(css).not.toMatch(/position|z-index|opacity|url|--custom/)
  })

  it.each(['margin: -2000px', 'margin-top: calc(0px - 2000px)'])('drops the negative margin %j', (style) => {
    expect(sanitizeStyle(style).css).toBe('')
  })

  it('keeps a positive margin', () => {
    expect(sanitizeStyle('margin: 4px').dropped).toBe(false)
  })

  it('keeps the allowed declarations next to a dropped one', () => {
    expect(sanitizeStyle('color: red; position: fixed').css).toBe('color: red')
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

  it.each([
    'script',
    'iframe',
    'object',
    'embed',
    'base',
    'meta',
    'link',
    'style',
    'form',
    'input',
    'button',
    'select',
    'textarea',
    'dialog'
  ])('renders <%s> as an inert placeholder by default', (tag) => {
    const { html, markdown } = renderEditor(`<${tag} src="https://example.com/x"></${tag}>`)

    expect(html).toContain(`data-mdx-blocked-tag="${tag}"`)
    expect(html).not.toContain(`<${tag}`)
    expect(markdown).toContain(`<${tag} src="https://example.com/x"`)
  })

  it('renders an allowed unsafe tag, still without unsafe attributes', () => {
    const { html } = renderEditor(
      '<iframe src="https://example.com/embed"></iframe>\n\n<iframe src="javascript:parent.__x=1" srcdoc="<b>x</b>"></iframe>',
      ['iframe']
    )

    expect(html).toContain('<iframe src="https://example.com/embed"')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('srcdoc')
  })

  it('drops id, name and unsafe style declarations from the view and keeps them in the markdown', () => {
    const source = '<div id="hostForm" name="getElementById" style="color: red; position: fixed">box</div>'
    const { html, markdown } = renderEditor(source)

    expect(html).toContain('style="color: red"')
    expect(html).not.toMatch(/hostForm|getElementById|position/)
    expect(markdown).toContain(source)
  })

  it('keeps an unsafe style of a style-only span out of the text node', () => {
    const source = 'text <span style="position: fixed; color: red">styled</span>'
    const { html, markdown } = renderEditor(source)

    expect(html).toContain('color: red')
    expect(html).not.toContain('position')
    expect(markdown).toContain('<span style="position: fixed; color: red">styled</span>')
  })

  it('still uses a safe style-only span as a text style', () => {
    const { html, markdown } = renderEditor('text <span style="color: red">styled</span>')

    expect(html).toMatch(/<span style="color: red;?" data-lexical-text="true">styled/)
    expect(markdown).toContain('<span style="color: red">styled</span>')
  })

  it('escapes a quote in the source of an exported image', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={`<img src='x" onerror="alert(1)' width="10" />`} plugins={[imagePlugin()]} />)
    const markdown = ref.current?.getMarkdown() ?? ''

    expect(markdown).toContain('src="x&quot; onerror=&quot;alert(1)"')
    expect(markdown).not.toContain(' onerror="')
  })
})

it.each(['className', 'style'])('preserves nested spans when %s is not a string', (name) => {
  const markdown = `A <span ${name}><span ${name}="inner">word</span></span>`
  expect(renderEditor(markdown).markdown).toBe(markdown)
})

it.each(['u', 'code', 'sub', 'sup'])('keeps attributes on %s with and without JSX', (tag) => {
  const markdown = 'A <' + tag + ' title="tip">word</' + tag + '> B'
  expect(renderEditor(markdown).markdown).toBe(markdown)
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} plugins={[jsxPlugin({ jsxComponentDescriptors: [] })]} />)
  expect(ref.current!.getMarkdown()).toBe(markdown)
})

it('exports the children of both adjacent spans when joining them', () => {
  expect(renderEditor('x <span>one</span><span>two</span>').markdown).toBe('x <span>onetwo</span>')
})

it('preserves both titles when nested spans cannot be merged', () => {
  const source = 'x <span title="first"><span title="second">text</span></span>'
  expect(renderEditor(source).markdown).toBe(source)
})
