import type { LexicalEditor } from 'lexical'
import type { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx'
import { htmlTags } from './MdastHTMLNode'
import uiStyles from '../../styles/ui.module.css'

/**
 * HTML tags that the editor does not render by default, because they can run script, load active content, change the whole page,
 * take part in a form of the host page, or (`dialog`) get a position on top of the page from the browser.
 * The markdown source keeps them; only the editor view leaves them out.
 * Pass some of them to the `allowedUnsafeHtmlTags` prop of the editor to render them anyway.
 * @group HTML
 */
export const UNSAFE_HTML_TAGS = [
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
] as const

/**
 * An HTML tag from {@link UNSAFE_HTML_TAGS}.
 * @group HTML
 */
export type UnsafeHTMLTag = (typeof UNSAFE_HTML_TAGS)[number]

// An allow list, so that an attribute the list does not name (a new platform feature, or one that a
// host-page library such as htmx or Alpine acts on) stays out of the view. `id` and `name` are
// absent because they can shadow host elements and clobber `document` and form properties; `for`,
// `form` and the `form*` attributes are absent because they reach host-page controls and forms.
const ALLOWED_ATTRIBUTES = new Set([
  'abbr',
  'align',
  'allow',
  'allowfullscreen',
  'alt',
  'border',
  'cellpadding',
  'cellspacing',
  'checked',
  'cite',
  'class',
  'classname',
  'cols',
  'colspan',
  'controls',
  'data',
  'datetime',
  'default',
  'dir',
  'disabled',
  'frameborder',
  'headers',
  'height',
  'hidden',
  'high',
  'href',
  'hreflang',
  'kind',
  'label',
  'lang',
  'loading',
  'loop',
  'low',
  'max',
  'maxlength',
  'min',
  'multiple',
  'muted',
  'open',
  'optimum',
  'placeholder',
  'playsinline',
  'poster',
  'preload',
  'readonly',
  'referrerpolicy',
  'rel',
  'reversed',
  'role',
  'rows',
  'rowspan',
  'sandbox',
  'scope',
  'scrolling',
  'selected',
  'size',
  'span',
  'src',
  'srclang',
  'start',
  'step',
  'style',
  'tabindex',
  'target',
  'title',
  'translate',
  'type',
  'valign',
  'value',
  'width',
  'wrap'
])

const URL_ATTRIBUTES = new Set(['href', 'src', 'data', 'poster', 'cite'])

// These input types submit or reset the form that contains the editor.
const FORM_ACTION_INPUT_TYPES = new Set(['submit', 'image', 'reset'])

const ALLOWED_CSS_PROPERTIES = new Set([
  'box-sizing',
  'caption-side',
  'clear',
  'color',
  'column-gap',
  'direction',
  'display',
  'empty-cells',
  'float',
  'gap',
  'height',
  'hyphens',
  'letter-spacing',
  'line-height',
  'max-height',
  'max-width',
  'min-height',
  'min-width',
  'overflow',
  'overflow-wrap',
  'row-gap',
  'tab-size',
  'table-layout',
  'unicode-bidi',
  'vertical-align',
  'white-space',
  'width',
  'word-break',
  'word-spacing',
  'word-wrap'
])

// Browsers report a shorthand as its longhands (`border` as `border-top-width` and others), so
// these match by prefix. Positioning, `z-index` and `opacity` are absent: they let an element
// cover the page invisibly.
const ALLOWED_CSS_PROPERTY_PREFIXES = [
  'align-',
  'background-',
  'border',
  'flex',
  'font',
  'justify-',
  'list-style',
  'margin',
  'outline',
  'overflow-',
  'padding',
  'text-',
  'white-space-'
]

// A negative margin moves an element over content outside its own box.
const NEGATIVE_OR_COMPUTED_LENGTH = /-|\(/

// The classes of the editor's own UI include a full-page overlay and fixed dialogs. Their names are
// the same for every user of a release, so markdown could name them to put content over the page.
// Lowercase, because class selectors ignore case when the host page has no doctype (quirks mode).
const EDITOR_UI_CLASSES = new Set(Object.values(uiStyles).flatMap((classNames) => classNames.toLowerCase().split(' ')))

// A value that loads a resource sends a request to a server of the author's choice when the document opens.
const RESOURCE_LOADING_CSS_VALUE = /(?:url|image|image-set|cross-fade|element|paint)\s*\(/i

// Same set as Lexical's LinkNode.sanitizeUrl, so raw HTML and markdown links follow one policy.
const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'sms:', 'tel:'])

// Relative URLs resolve against this base, so they count as https. The WHATWG parser also strips
// the tabs, newlines and control characters that browsers ignore in `java\tscript:` style payloads.
const RELATIVE_URL_BASE = 'https://relative.invalid/'

const allowedUnsafeTagsByEditor = new WeakMap<LexicalEditor, ReadonlySet<string>>()

/** @internal */
export function isSafeUrl(value: string): boolean {
  try {
    return SAFE_URL_PROTOCOLS.has(new URL(value, RELATIVE_URL_BASE).protocol)
  } catch {
    return false
  }
}

/** @internal */
export function registerAllowedUnsafeHtmlTags(editor: LexicalEditor, tags: readonly UnsafeHTMLTag[]): void {
  allowedUnsafeTagsByEditor.set(editor, new Set(tags))
}

/**
 * Nested editors (table cells, JSX children, directives) have no registration of their own,
 * so the root editor's allow list applies to them through the parent chain.
 * @internal
 */
export function isHtmlTagRenderable(tag: string, editor: LexicalEditor): boolean {
  // Serialized editor state (the editorState prop, Lexical clipboard data) can carry any tag
  // string, and createElement ignores case, so check the lowercase name against the known tags.
  tag = tag.toLowerCase()
  if (!htmlTags.includes(tag)) {
    return false
  }
  if (!(UNSAFE_HTML_TAGS as readonly string[]).includes(tag)) {
    return true
  }
  let current: LexicalEditor | null = editor
  while (current) {
    const allowed = allowedUnsafeTagsByEditor.get(current)
    if (allowed) {
      return allowed.has(tag)
    }
    current = current._parentEditor
  }
  return false
}

let styleProbe: HTMLElement | undefined

/**
 * Keeps the declarations of an inline style that only change how the content looks.
 * `dropped` is true if the result differs from the source.
 * @internal
 */
export function sanitizeStyle(value: string): { css: string; dropped: boolean } {
  // An element of an inert document parses the declarations as the browser will, without applying them.
  styleProbe ??= document.implementation.createHTMLDocument('').createElement('span')
  styleProbe.setAttribute('style', value)
  const declarations = styleProbe.style
  const kept: string[] = []
  let dropped = false
  for (const property of Array.from(declarations)) {
    const propertyValue = declarations.getPropertyValue(property)
    const allowed = ALLOWED_CSS_PROPERTIES.has(property) || ALLOWED_CSS_PROPERTY_PREFIXES.some((prefix) => property.startsWith(prefix))
    const unsafeValue =
      RESOURCE_LOADING_CSS_VALUE.test(propertyValue) || (property.startsWith('margin') && NEGATIVE_OR_COMPUTED_LENGTH.test(propertyValue))
    if (allowed && !unsafeValue) {
      kept.push(`${property}: ${propertyValue}${declarations.getPropertyPriority(property) ? ' !important' : ''}`)
    } else {
      dropped = true
    }
  }
  styleProbe.removeAttribute('style')
  return { css: kept.join('; '), dropped }
}

/**
 * Returns the attributes that are safe to set on the DOM element of the given tag: only the allowed
 * attribute names, URL attributes only with an allowed scheme, and inline styles without the
 * declarations that {@link sanitizeStyle} drops.
 * @internal
 */
export function sanitizeHtmlAttributes(
  attributes: (MdxJsxAttribute | MdxJsxExpressionAttribute)[],
  tag = ''
): { name: string; value: string }[] {
  tag = tag.toLowerCase()
  const result: { name: string; value: string }[] = []
  for (const attribute of attributes) {
    // An expression value is JavaScript source, not an attribute value the DOM can use.
    if (attribute.type !== 'mdxJsxAttribute' || (attribute.value != null && typeof attribute.value !== 'string')) {
      continue
    }
    const name = attribute.name.toLowerCase()
    if (!ALLOWED_ATTRIBUTES.has(name) && !name.startsWith('aria-')) {
      continue
    }
    let value = attribute.value ?? ''
    if (URL_ATTRIBUTES.has(name) && !isSafeUrl(value)) {
      continue
    }
    // A named target can load the URL into a frame or window of the host application.
    if (name === 'target' && value.toLowerCase() !== '_blank') {
      continue
    }
    if (name === 'type') {
      // Without an explicit type, a button submits the form that contains the editor.
      if (tag === 'button') {
        continue
      }
      if (tag === 'input' && FORM_ACTION_INPUT_TYPES.has(value.trim().toLowerCase())) {
        value = 'button'
      }
    }
    if (name === 'class' || name === 'classname') {
      value = value
        .split(/\s+/)
        .filter((className) => className !== '' && !EDITOR_UI_CLASSES.has(className.toLowerCase()))
        .join(' ')
      if (value === '') {
        continue
      }
    }
    if (name === 'style') {
      const { css, dropped } = sanitizeStyle(value)
      if (dropped) {
        if (css === '') {
          continue
        }
        value = css
      }
    }
    result.push({ name: attribute.name, value })
  }
  if (tag === 'button') {
    result.push({ name: 'type', value: 'button' })
  }
  return result
}
