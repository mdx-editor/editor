import { EditorState, type Extension, StateField, type Transaction } from '@codemirror/state'
import type { Realm } from '@mdxeditor/gurx'
import { $getRoot, createEditor } from 'lexical'
import { importMarkdownToLexical } from '../../importMarkdownToLexical'
import {
  codeBlockEditorDescriptors$,
  defaultCodeBlockLanguage$,
  directiveDescriptors$,
  importVisitors$,
  jsxComponentDescriptors$,
  jsxKindMismatchPolicy$,
  maxLength$,
  mdastExtensions$,
  rootEditorNodes$,
  syntaxExtensions$
} from '../core'

/**
 * The number maxLengthPlugin limits in rich-text mode: the size of the text content after import.
 * Returns null if the Markdown cannot be imported.
 */
function visibleTextLength(realm: Realm, markdown: string): number | null {
  const editor = createEditor({
    nodes: realm.getValue(rootEditorNodes$),
    onError: (error) => {
      throw error
    }
  })
  let length = 0
  try {
    editor.update(
      () => {
        importMarkdownToLexical({
          root: $getRoot(),
          markdown,
          visitors: realm.getValue(importVisitors$),
          mdastExtensions: realm.getValue(mdastExtensions$),
          syntaxExtensions: realm.getValue(syntaxExtensions$),
          jsxComponentDescriptors: realm.getValue(jsxComponentDescriptors$),
          jsxKindMismatchPolicy: realm.getValue(jsxKindMismatchPolicy$),
          directiveDescriptors: realm.getValue(directiveDescriptors$),
          codeBlockEditorDescriptors: realm.getValue(codeBlockEditorDescriptors$),
          defaultCodeBlockLanguage: realm.getValue(defaultCodeBlockLanguage$)
        })
        length = $getRoot().getTextContentSize()
      },
      { discrete: true }
    )
  } catch {
    return null
  }
  return length
}

function insertsText(transaction: Transaction) {
  let inserts = false
  transaction.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
    inserts ||= inserted.length > 0
  })
  return inserts
}

/**
 * Applies the limit of maxLengthPlugin to a CodeMirror editor. Does nothing without the plugin.
 * @internal
 */
export function maxLengthExtension(realm: Realm): Extension[] {
  // The limit is read on every use: a state can be built before maxLengthPlugin is initialized.
  const measure = (markdown: string) => (realm.getValue(maxLength$) === Infinity ? null : visibleTextLength(realm, markdown))

  const visibleLength = StateField.define<number>({
    create: (state) => measure(state.doc.toString()) ?? state.doc.length,
    update: (previous, transaction) => {
      if (!transaction.docChanged) return previous
      // Unfinished syntax cannot be imported while the user types it, so count the raw change instead.
      return measure(transaction.newDoc.toString()) ?? previous + transaction.newDoc.length - transaction.startState.doc.length
    }
  })

  const limit = EditorState.transactionFilter.of((transaction) => {
    const maxLength = realm.getValue(maxLength$)
    // Deleting is always allowed: removing markup can increase the visible length.
    if (maxLength === Infinity || !transaction.docChanged || !insertsText(transaction)) return transaction
    const next = transaction.state.field(visibleLength)
    // Content that is already over the limit can be edited as long as it does not grow.
    return next <= maxLength || next <= transaction.startState.field(visibleLength) ? transaction : []
  })

  return [visibleLength, limit]
}
