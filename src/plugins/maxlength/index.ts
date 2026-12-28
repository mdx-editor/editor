import { $trimTextContentFromAnchor } from '@lexical/selection'
import { $restoreEditorState } from '@lexical/utils'
import { $getSelection, $hasUpdateTag, $isRangeSelection, $setCompositionKey, COMPOSITION_START_TAG, EditorState, RootNode } from 'lexical'
import { realmPlugin } from '../../RealmWithPlugins'
import { createRootEditorSubscription$, maxLength$ } from '../core'

// Unicode mode matches only unpaired surrogates, leaving intact pairs alone.
const UNPAIRED_SURROGATE = /[\uD800-\uDFFF]/gu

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
      let compositionStartedAtLimit = false

      return editor.registerNodeTransform(RootNode, (rootNode: RootNode) => {
        const prevEditorState = editor.getEditorState()
        if ($hasUpdateTag(COMPOSITION_START_TAG)) {
          // The IME may select its own preedit text. Only a selection that predates composition makes room for a replacement.
          compositionStartedAtLimit = prevEditorState.read(
            () => $getSelection()?.isCollapsed() === true && rootNode.getTextContentSize() === maxLength
          )
        }
        const rejectComposition = compositionStartedAtLimit && editor.isComposing()
        const selection = $getSelection()
        if (!$isRangeSelection(selection) || (!selection.isCollapsed() && !rejectComposition)) {
          return
        }
        const prevTextContentSize = prevEditorState.read(() => rootNode.getTextContentSize())
        const textContentSize = rootNode.getTextContentSize()
        if (prevTextContentSize !== textContentSize) {
          const delCount = textContentSize - maxLength
          const anchor = selection.anchor

          if (delCount > 0) {
            // Restore the old editor state instead if the last
            // text content was already at the limit.
            if (prevTextContentSize === maxLength && lastRestoredEditorState !== prevEditorState) {
              lastRestoredEditorState = prevEditorState
              // Removing the entire preedit can cancel the browser's composition without a compositionend event.
              if (rejectComposition) $setCompositionKey(null)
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
