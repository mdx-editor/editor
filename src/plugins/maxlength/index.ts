import { $trimTextContentFromAnchor } from '@lexical/selection'
import { $restoreEditorState } from '@lexical/utils'
import {
  $addUpdateTag,
  $getRoot,
  $getSelection,
  $getNodeByKey,
  $isElementNode,
  $isTextNode,
  $hasUpdateTag,
  $isRangeSelection,
  COMPOSITION_END_TAG,
  COMPOSITION_START_TAG,
  EditorState,
  type LexicalNode,
  RootNode
} from 'lexical'
import { fittingPrefix } from './grapheme'
import { realmPlugin } from '../../RealmWithPlugins'
import { createRootEditorSubscription$, maxLength$, SET_MARKDOWN_TAG } from '../core'

// Unicode mode matches only unpaired surrogates, leaving intact pairs alone.
const UNPAIRED_SURROGATE = /[\uD800-\uDFFF]/gu

function $offsetInRoot(node: LexicalNode): number {
  let offset = 0
  for (let current: LexicalNode | null = node; current; current = current.getParent()) {
    for (const sibling of current.getPreviousSiblings()) {
      offset += sibling.getTextContentSize()
      // Lexical's root text separates blocks with two newlines, unlike selection text.
      if ($isElementNode(sibling) && !sibling.isInline()) offset += 2
    }
  }
  return offset
}

function $trimComposition(original: EditorState, growth: number, overflow: number) {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return false
  const end = selection.isBackward() ? selection.anchor : selection.focus
  const node = end.getNode()
  if (!$isTextNode(node)) return false
  // The caret can still be inside the committed word. Prefer the original
  // range, and verify both sides before removing anything from the node.
  const text = node.getTextContent()
  const key = node.getKey()
  const range = original.read(() => {
    const before = $getSelection()
    const sameNode = $isRangeSelection(before) && before.anchor.key === key && before.focus.key === key
    // Replacing an entire text node can give the committed word a new key.
    if ($isRangeSelection(before) && !sameNode && !before.isCollapsed()) {
      const [start, finish] = before.isBackward() ? [before.focus, before.anchor] : [before.anchor, before.focus]
      if (start.type !== 'text' || finish.type !== 'text') return null
      const from = $offsetInRoot(start.getNode()) + start.offset
      const to = $offsetInRoot(finish.getNode()) + finish.offset
      const previous = $getRoot().getTextContent()
      return { from, length: growth + to - from, prefix: previous.slice(0, from), suffix: previous.slice(to) }
    }
    const previous = $getNodeByKey(key)?.getTextContent() ?? ''
    const replaced = sameNode ? before.getTextContent() : ''
    const length = growth + replaced.length
    const from = sameNode ? Math.min(before.anchor.offset, before.focus.offset) : end.offset - length
    if (from < 0 || from + length > text.length) return null
    if (text.slice(0, from) + replaced + text.slice(from + length) !== previous) return null
    return { from, length }
  })
  if (!range) return false
  let { from } = range
  const { length } = range
  if (range.prefix !== undefined) {
    // The IME can merge paragraphs or remove the original text nodes.
    const current = $getRoot().getTextContent()
    if (!current.startsWith(range.prefix) || !current.endsWith(range.suffix)) return false
    from -= $offsetInRoot(node)
    if (from < 0 || from + length > text.length) return false
  }
  const word = text.slice(from, from + length)
  const keep = fittingPrefix(word, word.length - overflow)
  if (!keep) return false
  node.spliceText(from + keep, word.length - keep, '', true)
  return true
}

/**
 * A plugin that limits the maximum length of the text content of the editor.
 * Adapted from the Lexical plugin. https://github.com/facebook/lexical/blob/main/packages/lexical-playground/src/plugins/MaxLengthPlugin/index.tsx
 *
 * In source and diff mode, the limit counts the visible text of the parsed Markdown.
 * @example
 * ```tsx
 *    <MDXEditor plugins={[maxLengthPlugin(100)]} markdown={'hello world'} />
 * ```
 * @group Utilities
 */
export const maxLengthPlugin = realmPlugin<number>({
  init: (realm, maxLength = Infinity) => {
    realm.pub(maxLength$, maxLength)
    realm.pub(createRootEditorSubscription$, (editor) => {
      let lastRestoredEditorState: EditorState | null = null
      let beforeComposition: EditorState | null = null

      return editor.registerNodeTransform(RootNode, (rootNode: RootNode) => {
        // Desktop WebKit can commit without a composition-end tag. Only an
        // explicit replacement should discard the pre-composition snapshot.
        if ($hasUpdateTag(SET_MARKDOWN_TAG)) {
          beforeComposition = null
          return
        }
        const prevEditorState = editor.getEditorState()
        if ($hasUpdateTag(COMPOSITION_START_TAG)) beforeComposition = prevEditorState
        // The preedit can be longer than the committed word. Keep the original
        // selection and text until the IME has finished replacing it.
        if (beforeComposition) {
          if (editor.isComposing()) return
          // History needs the end tag even when WebKit omits it.
          $addUpdateTag(COMPOSITION_END_TAG)
          const original = beforeComposition
          beforeComposition = null
          const size = rootNode.getTextContentSize()
          const growth = size - original.read(() => rootNode.getTextContentSize())
          if (size > maxLength && growth > 0 && !$trimComposition(original, growth, size - maxLength)) {
            $restoreEditorState(editor, original)
          }
          return
        }
        const selection = $getSelection()
        if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
          return
        }
        const prevTextContentSize = prevEditorState.read(() => rootNode.getTextContentSize())
        const textContentSize = rootNode.getTextContentSize()
        if (prevTextContentSize < textContentSize) {
          const delCount = textContentSize - maxLength
          const anchor = selection.anchor

          if (delCount > 0) {
            // Restore the old editor state instead if the last
            // text content was already at the limit.
            if (prevTextContentSize >= maxLength && lastRestoredEditorState !== prevEditorState) {
              lastRestoredEditorState = prevEditorState
              $restoreEditorState(editor, prevEditorState)
            } else {
              // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- Lexical constructs Point instances but exposes selection endpoints as PointType.
              $trimTextContentFromAnchor(editor, anchor, delCount)
              // Lexical can cut a surrogate pair in a preceding node during a multi-node paste.
              for (const node of rootNode.getAllTextNodes()) {
                const text = node.getTextContent()
                const valid = text.replace(UNPAIRED_SURROGATE, '')
                if (valid === text) continue
                node.setTextContent(valid)
                const caret = $getSelection()
                if ($isRangeSelection(caret) && caret.isCollapsed() && caret.anchor.key === node.getKey()) {
                  const offset = text.slice(0, caret.anchor.offset).replace(UNPAIRED_SURROGATE, '').length
                  caret.setTextNodeRange(node, offset, node, offset)
                }
              }
            }
          }
        }
      })
    })
  }
})
