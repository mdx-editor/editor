import type { LexicalEditor } from 'lexical'
import type { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx'
import { htmlTags } from './MdastHTMLNode'

/**
 * HTML tags that the editor does not render by default, because they can run script, load active content, or change the whole page.
 * The markdown source keeps them; only the editor view leaves them out.
 * Pass some of them to the `allowedUnsafeHtmlTags` prop of the editor to render them anyway.
 * @group HTML
 */
export const UNSAFE_HTML_TAGS = ['script', 'iframe', 'object', 'embed', 'base', 'meta', 'link', 'style'] as const

/**
 * An HTML tag from {@link UNSAFE_HTML_TAGS}.
 * @group HTML
 */
export type UnsafeHTMLTag = (typeof UNSAFE_HTML_TAGS)[number]

const URL_ATTRIBUTES = new Set([
  'href',
  'src',
  'action',
  'formaction',
  'data',
  'poster',
  'xlink:href',
  'background',
  'cite',
  'longdesc',
  'codebase'
])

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

/**
 * Returns the attributes that are safe to set on a DOM element: no event handlers, no srcdoc,
 * and URL attributes only with an allowed scheme.
 * @internal
 */
export function sanitizeHtmlAttributes(attributes: (MdxJsxAttribute | MdxJsxExpressionAttribute)[]): { name: string; value: string }[] {
  const result: { name: string; value: string }[] = []
  for (const attribute of attributes) {
    // An expression value is JavaScript source, not an attribute value the DOM can use.
    if (attribute.type !== 'mdxJsxAttribute' || (attribute.value != null && typeof attribute.value !== 'string')) {
      continue
    }
    const name = attribute.name.toLowerCase()
    if (name.startsWith('on') || name === 'srcdoc') {
      continue
    }
    const value = attribute.value ?? ''
    if (URL_ATTRIBUTES.has(name) && !isSafeUrl(value)) {
      continue
    }
    result.push({ name: attribute.name, value })
  }
  return result
}
