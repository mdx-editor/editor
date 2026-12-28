import { EditorView } from '@codemirror/view'
import { ChangeSet, EditorState, type Extension, Facet, Prec, StateField, type Text, type Transaction } from '@codemirror/state'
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
  syntaxExtensions$,
  canEstimateTextLength$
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

const realmFacet = Facet.define<Realm, Realm>({ combine: ([realm]) => realm })

interface VisibleLength {
  fits: boolean
  /** The last document that could be imported. If there was none, the one the state was created with. */
  doc: Text
  /** The length of that document. Null if it cannot be imported either. */
  imported: () => number | null
  /** The changes since that document. */
  since: ChangeSet
}

function startCounting(realm: Realm, doc: Text, fits = false): VisibleLength {
  let length: number | null | undefined
  return {
    fits,
    doc,
    // Measured on first use: a state can be created before the plugins are initialized.
    imported: () => (length === undefined ? (length = visibleTextLength(realm, doc.toString())) : length),
    since: ChangeSet.empty(doc.length)
  }
}

/** @internal */
export const visibleLength = StateField.define<VisibleLength>({
  create: (state) => startCounting(state.facet(realmFacet), state.doc),
  update: (previous, transaction) => {
    if (!transaction.docChanged) return previous
    const realm = transaction.startState.facet(realmFacet)
    const max = realm.getValue(maxLength$)
    const doc = transaction.newDoc
    // For ordinary paragraphs the source length bounds the visible length.
    // Keep the exact count lazy in case the next edit introduces unfinished syntax.
    if (max === Infinity || (doc.length <= max && proseFits(realm, doc.toString(), max))) {
      return startCounting(realm, doc, true)
    }
    const next = startCounting(realm, doc)
    if (next.imported() !== null) return next
    // Unfinished syntax cannot be imported while the user types it.
    return { ...previous, fits: false, since: previous.since.compose(transaction.changes) }
  }
})

function proseFits(realm: Realm, markdown: string, max: number) {
  if (/[^\p{L}\p{N} .,!?;:'"*()_\n-]/u.test(markdown) || /^(?![-*] \p{L})[^\p{L}\n]/mu.test(markdown)) return false
  // Each flat bullet pays for its item separator with its marker. Reserve two
  // more characters per item for block boundaries and a trailing paragraph.
  const bullets = markdown.match(/^[-*] /gm)?.length ?? 0
  return markdown.length + 2 * bullets <= max && realm.getValue(canEstimateTextLength$)(bullets > 0)
}

/** The length of the common start and end of two strings: text that was kept, or removed and then put back. */
function unchangedLength(removed: string, inserted: string) {
  const max = Math.min(removed.length, inserted.length)
  let start = 0
  while (start < max && removed[start] === inserted[start]) start++
  let end = 0
  while (end < max - start && removed.at(-1 - end) === inserted.at(-1 - end)) end++
  return start + end
}

function getVisibleLength(state: EditorState) {
  const { doc, imported, since } = state.field(visibleLength)
  const length = imported()
  if (length === null) return state.doc.length
  if (since.empty) return length
  // Removed text gives no room back here: it may have been a URL or other markup that was never counted.
  let added = 0
  since.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    added += inserted.length - unchangedLength(doc.sliceString(fromA, toA), inserted.toString())
  })
  return Math.min(length + added, state.doc.length)
}

/** Whether no change adds anything. Blanks that a deletion leaves behind, as Backspace on a list marker does, do not count. */
function onlyRemoves(transaction: Transaction) {
  let removes = true
  transaction.changes.iterChanges((_fromA, _toA, _fromB, _toB, inserted) => {
    removes &&= inserted.length === 0 || (transaction.isUserEvent('delete') && /^[ \t]*$/.test(inserted.toString()))
  })
  return removes
}

function fitsLimit(state: EditorState, max: number) {
  return state.field(visibleLength).fits || getVisibleLength(state) <= max
}

/**
 * Applies the limit of maxLengthPlugin to a CodeMirror editor. Does nothing without the plugin.
 * Must come before the custom extensions: CodeMirror runs the filter with the highest precedence last,
 * so it sees what the custom ones made of the edit.
 * @internal
 */
export function maxLengthExtension(realm: Realm, publish?: (markdown: string) => void): Extension[] {
  let composition: { start: EditorState; changes: ChangeSet } | null = null
  const limit = EditorState.transactionFilter.of((transaction) => {
    const max = realm.getValue(maxLength$)
    // Removing is always allowed, even if it turns markup into visible text.
    if (max === Infinity || !transaction.docChanged || onlyRemoves(transaction)) return transaction
    if (composition && transaction.isUserEvent('input.type.compose')) return transaction
    return fitsLimit(transaction.state, max) ? transaction : []
  })
  const extensions: Extension[] = [Prec.highest(limit), visibleLength, realmFacet.of(realm)]
  if (!publish) return extensions

  extensions.push(
    EditorView.domEventHandlers({
      compositionstart(_, view) {
        if (realm.getValue(maxLength$) !== Infinity) {
          composition = { start: view.state, changes: ChangeSet.empty(view.state.doc.length) }
        }
      },
      compositionend(_, view) {
        const pending = composition
        if (!pending) return
        // CodeMirror may still have the final DOM mutation queued for delivery.
        queueMicrotask(() => {
          if (composition !== pending || !view.dom.isConnected) return
          composition = null
          const { start, changes } = pending
          if (fitsLimit(view.state, realm.getValue(maxLength$)) || getVisibleLength(view.state) <= getVisibleLength(start)) {
            publish(view.state.doc.toString())
          } else {
            // Join the rollback to the composition so undo cannot restore the preedit.
            view.dispatch({
              changes: changes.invert(start.doc),
              selection: start.selection,
              userEvent: 'input.type.compose',
              filter: false
            })
          }
        })
      }
    }),
    EditorView.updateListener.of(({ state, transactions, changes }) => {
      if (composition) {
        if (transactions.every((tr) => !tr.docChanged || tr.isUserEvent('input.type.compose'))) {
          composition.changes = composition.changes.compose(changes)
          return
        }
        composition = null
      }
      publish(state.doc.toString())
    })
  )
  return extensions
}
