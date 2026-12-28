import { EditorView } from '@codemirror/view'
import { ChangeSet, EditorState, type Extension, Facet, Prec, StateField, type Text, Transaction } from '@codemirror/state'
import { fittingPrefix } from '../maxlength/grapheme'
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
  /** Non-null only when the prose estimate proves that the document fits. */
  blockMarkers: number | null
  /** The last document that could be imported. If there was none, the one the state was created with. */
  doc: Text
  /** The length of that document. Null if it cannot be imported either. */
  imported: () => number | null
  /** The changes since that document. */
  since: ChangeSet
}

function startCounting(realm: Realm, doc: Text, blockMarkers: number | null = null): VisibleLength {
  let length: number | null | undefined
  return {
    blockMarkers,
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
    if (max === Infinity) return startCounting(realm, doc)
    if (doc.length <= max) {
      const markers = countBlockMarkers(previous, transaction, realm)
      // Allow a block boundary per line (including the trailing paragraph),
      // plus one per nested container or list restart.
      if (markers !== null && doc.length + 2 * (doc.lines + markers) <= max) {
        return startCounting(realm, doc, markers)
      }
    }
    const next = startCounting(realm, doc)
    if (next.imported() !== null) return next
    // Unfinished syntax cannot be imported while the user types it.
    return { ...previous, blockMarkers: null, since: previous.since.compose(transaction.changes) }
  }
})

function markerCount(markdown: string) {
  let count = 0
  // A quote marker can also delimit the next list marker. Check the preceding
  // character without consuming it or requiring regex lookbehind.
  for (const match of markdown.matchAll(/>|(?:[-+*]|\d{1,9}[.)])(?=[ \t]|$)/gm)) {
    if (match[0] === '>' || match.index === 0 || /[ \t>\n\r\u2028\u2029]/.test(markdown[match.index - 1])) count++
  }
  return count
}

function countBlockMarkers(previous: VisibleLength, transaction: Transaction, realm: Realm) {
  const doc = transaction.newDoc
  let markdown: string
  let markers = 0
  if (previous.blockMarkers === null) {
    markdown = doc.toString()
  } else {
    // Eligibility depends only on complete lines. Include both sides of any
    // inserted or deleted newline, even when several edits touch the same line.
    const old = previous.doc
    let from = old.length
    let to = 0
    transaction.changes.iterChangedRanges((start, end) => {
      from = Math.min(from, start)
      to = Math.max(to, end)
    })
    from = old.lineAt(from).from
    to = old.lineAt(to).to
    markers = previous.blockMarkers - markerCount(old.sliceString(from, to))
    markdown = doc.sliceString(from, to + doc.length - old.length)
  }
  // Keep the last importable document while typing unfinished MDX or references.
  // Directive attributes can also expand when serialized back to literal text.
  if (/[<{]|\]:|^(?:import|export)\s/m.test(markdown)) return null
  if (!realm.getValue(canEstimateTextLength$)(markdown)) return null
  return markers + markerCount(markdown)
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
  return state.field(visibleLength).blockMarkers !== null || getVisibleLength(state) <= max
}

interface Composition {
  start: EditorState
  changes: ChangeSet
}

function limitComposition(view: EditorView, { start, changes }: Composition, max: number) {
  const ranges: { from: number; to: number; removed: number; word: string }[] = []
  changes.iterChanges((a, b, from, to, inserted) => {
    ranges.push({ from, to, removed: b - a, word: inserted.toString() })
  })
  if (ranges.length === 1) {
    const { from, to, removed, word } = ranges[0]
    const excess = getVisibleLength(view.state) - max
    let keep = fittingPrefix(word, word.length - excess)
    const minimum = removed ? 1 : 0
    while (keep >= minimum) {
      // Removing markup can expose text that was hidden in the full commit.
      // Mapping the deletion through history also removes an empty undo step.
      const trimmed = view.state.update({
        changes: { from: from + keep, to },
        selection: { anchor: from + keep },
        annotations: Transaction.addToHistory.of(false),
        filter: false
      })
      if (!keep || fitsLimit(trimmed.state, max)) {
        view.dispatch(trimmed)
        return
      }
      keep = fittingPrefix(word, keep - (getVisibleLength(trimmed.state) - max))
    }
  }
  // Dispatch the inverse so MergeView updates both sides of the diff.
  view.dispatch({
    changes: changes.invert(start.doc),
    selection: start.selection,
    userEvent: 'input.type.compose',
    filter: false
  })
  // Restoring replaced text leaves an undo entry that replaces it with itself.
  if (view.state.doc.eq(start.doc)) view.setState(start)
}

/**
 * Applies the limit of maxLengthPlugin to a CodeMirror editor. Does nothing without the plugin.
 * Must come before the custom extensions: CodeMirror runs the filter with the highest precedence last,
 * so it sees what the custom ones made of the edit.
 * @internal
 */
export function maxLengthExtension(realm: Realm, publish?: (markdown: string) => void): Extension[] {
  let composition: Composition | null = null
  const limit = EditorState.transactionFilter.of((transaction) => {
    const max = realm.getValue(maxLength$)
    // Removing is always allowed, even if it turns markup into visible text.
    if (max === Infinity || !transaction.docChanged) return transaction
    if (onlyRemoves(transaction)) {
      // A Backspace can arrive while CodeMirror still owes us the final
      // composition measurement. Undo must not resurrect the untrimmed word.
      if (composition && !composition.changes.empty && transaction.isUserEvent('delete')) {
        return [{ userEvent: 'input.type.compose' }, transaction]
      }
      return transaction
    }
    if (composition && transaction.isUserEvent('input.type.compose')) return transaction
    return fitsLimit(transaction.state, max) ? transaction : []
  })
  const extensions: Extension[] = [Prec.highest(limit), visibleLength, realmFacet.of(realm)]
  if (!publish) return extensions

  extensions.push(
    EditorView.domEventHandlers({
      compositionstart(_, view) {
        if (realm.getValue(maxLength$) === Infinity) return
        // A new composition can start before CodeMirror has read the previous
        // commit. Keep its rollback point and invalidate the pending callback.
        composition = composition ? { ...composition } : { start: view.state, changes: ChangeSet.empty(view.state.doc.length) }
      },
      compositionend(event, view) {
        const pending = composition
        if (!pending) return
        const finish = () => {
          if (composition !== pending || !view.dom.isConnected) return
          composition = null
          const { start } = pending
          if (fitsLimit(view.state, realm.getValue(maxLength$)) || getVisibleLength(view.state) <= getVisibleLength(start)) {
            publish(view.state.doc.toString())
          } else {
            limitComposition(view, pending, realm.getValue(maxLength$))
          }
        }
        // On iOS CodeMirror defers shrinking preedits until its next measurement.
        // If the committed word is already in state, finish before the next edit.
        let committed = !pending.changes.empty
        pending.changes.iterChanges((_from, _to, _fromB, _toB, inserted) => {
          committed &&= inserted.toString() === event.data
        })
        if (committed) {
          queueMicrotask(finish)
        } else {
          view.requestMeasure({
            read: () => {
              queueMicrotask(finish)
            }
          })
        }
      }
    }),
    EditorView.updateListener.of(({ state, transactions, changes }) => {
      if (composition) {
        if (transactions.every((tr) => !tr.docChanged || tr.isUserEvent('input.type.compose'))) {
          // A rollback must retain host changes such as switching the diff to read-only.
          for (const tr of transactions) {
            if (tr.reconfigured) composition.start = composition.start.update({ effects: tr.effects, filter: false }).state
          }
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
