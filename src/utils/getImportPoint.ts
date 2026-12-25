import type { LexicalNode } from 'lexical'
import type { ImportPoint } from '../importMarkdownToLexical'

// insertMarkdown collects nodes at the insertion point instead of using a Lexical element.
function canAppend(parent: LexicalNode | ImportPoint): parent is ImportPoint {
  return 'append' in parent && typeof parent.append === 'function'
}

export function getImportPoint(parent: LexicalNode | ImportPoint): ImportPoint {
  if (!canAppend(parent)) throw new Error('Cannot append Markdown children to ' + parent.getType())
  return parent
}
