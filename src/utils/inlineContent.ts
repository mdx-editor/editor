import type * as Mdast from 'mdast'
import { toMarkdown } from 'mdast-util-to-markdown'
import type { ToMarkdownExtension } from '../exportMarkdownFromLexical'

// The newlines are replaced with spaces below, so a hard break must not leave its backslash behind.
const breakAsNewline: ToMarkdownExtension = { handlers: { break: () => '\n' } }

// Paste can introduce multiple blocks even in editors that only accept phrasing content.
export function inlineContent(root: Mdast.Root, extensions: ToMarkdownExtension[]): Mdast.PhrasingContent[] {
  const result: Mdast.PhrasingContent[] = []
  for (const [index, child] of root.children.entries()) {
    if (index > 0) result.push({ type: 'text', value: ' ' })
    if (child.type === 'paragraph' || child.type === 'heading') {
      for (const item of child.children) result.push(item)
    } else {
      result.push({
        type: 'text',
        value: toMarkdown(child, { extensions: [...extensions, breakAsNewline] })
          .trim()
          .replace(/\r?\n/g, ' ')
      })
    }
  }
  return result
}
