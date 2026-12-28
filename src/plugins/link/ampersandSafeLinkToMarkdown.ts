import type { Link, Parents } from 'mdast'
import { defaultHandlers, type ConstructName, type Handle, type State, type Unsafe } from 'mdast-util-to-markdown'
import type { ToMarkdownExtension } from '../../exportMarkdownFromLexical'

type PeekableHandle = Handle & { peek?: (node: Link, parent: Parents | undefined, state: State) => string }

const DESTINATIONS: ConstructName[] = ['destinationRaw', 'destinationLiteral']
const CHARACTER_REFERENCE = '(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});'

// The serializer shares its escaping rules across all links in a document.
const destinationRules = new WeakMap<Unsafe[], Unsafe[]>()

function allowBareAmpersandInDestination(unsafe: Unsafe[]): Unsafe[] {
  const cached = destinationRules.get(unsafe)
  if (cached) return cached
  const patched = unsafe.map((pattern) =>
    pattern.character === '&' && pattern.inConstruct === 'phrasing' ? { ...pattern, notInConstruct: DESTINATIONS } : pattern
  )
  patched.push({ character: '&', after: CHARACTER_REFERENCE, inConstruct: DESTINATIONS })
  destinationRules.set(unsafe, patched)
  return patched
}

const defaultLink: PeekableHandle = defaultHandlers.link

const link: PeekableHandle = (node: Link, parent, state, info) => {
  if (!node.url.includes('&')) return defaultLink(node, parent, state, info)
  const original = state.unsafe
  state.unsafe = allowBareAmpersandInDestination(original)
  try {
    return defaultLink(node, parent, state, info)
  } finally {
    state.unsafe = original
  }
}
link.peek = defaultLink.peek

export const ampersandSafeLinkToMarkdown: ToMarkdownExtension = { handlers: { link } }
