import type { PhrasingContent } from 'mdast'
import { directiveFromMarkdown, type TextDirective } from 'mdast-util-directive'
import { fromMarkdown } from 'mdast-util-from-markdown'
import type { Handle, Info, State } from 'mdast-util-to-markdown'
import { directive } from 'micromark-extension-directive'
import type { ToMarkdownExtension } from '../../exportMarkdownFromLexical'

type PeekableHandle = Handle & { peek?: Handle }

// None of these can be part of a directive name or open its label or attributes, so the common case in prose needs no parsing.
const NEVER_CHANGES_DIRECTIVE = /^[\s.,;!?)]?$/

// The following siblings that change how the text right after the directive is written. Formatting after the next one counts:
// a one-letter text between the directive and formatting can be written as a character reference (`:foo&#x62;**.x**`),
// which leaves the directive intact.
function decidingSiblings(siblings: PhrasingContent[], state: State): PhrasingContent[] {
  let end = 1
  while (end < siblings.length) {
    if (!('attention' in state.handlers[siblings[end]!.type])) break
    end++
  }
  return siblings.slice(0, end)
}

// Writes the directive as it would appear in the document and reads it back.
function keepsItsEnd(value: string, siblings: PhrasingContent[], state: State, info: Info): boolean {
  const probe = siblings.length
    ? state.containerPhrasing({ type: 'paragraph', children: [{ type: 'html', value }, ...decidingSiblings(siblings, state)] }, info)
    : value + info.after
  const [block] = fromMarkdown(probe, { extensions: [directive()], mdastExtensions: [directiveFromMarkdown()] }).children
  const first = block.type === 'paragraph' ? block.children[0] : undefined
  return first?.type === 'textDirective' && first.position?.end.offset === value.length
}

/**
 * A text directive without a label or attributes is written as `:name`, which what follows can change:
 * `:foo` + `bar` reads back as `:foobar`. Empty braces end the name in that case.
 */
export function closeTextDirectives(extension: ToMarkdownExtension): ToMarkdownExtension {
  const original: PeekableHandle | undefined = extension.handlers?.textDirective
  if (!original) return extension
  // True while the text after a directive is written only to look at its start. Directives in there need no check of their own,
  // and checking them would double the work at every level of nesting.
  let probing = false

  const textDirective: PeekableHandle = (node: TextDirective, parent, state, info) => {
    const value = original(node, parent, state, info)
    if (probing || value !== `:${node.name}` || NEVER_CHANGES_DIRECTIVE.test(info.after)) return value
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A text directive is phrasing content, so its siblings are too.
    const children = (parent?.children ?? []) as PhrasingContent[]
    const next = children.indexOf(node) + 1
    // The next directive starts with a colon, so this name has to be closed. Not probing also avoids writing that directive twice.
    if (children[next]?.type === 'textDirective') return `${value}{}`
    probing = true
    try {
      return keepsItsEnd(value, children.slice(next), state, info) ? value : `${value}{}`
    } finally {
      probing = false
    }
  }
  textDirective.peek = original.peek

  return { ...extension, handlers: { ...extension.handlers, textDirective } }
}
