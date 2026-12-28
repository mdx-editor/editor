import { $trimTextContentFromAnchor } from '@lexical/selection'
import { $restoreEditorState } from '@lexical/utils'
import { $getSelection, $hasUpdateTag, $isRangeSelection, COMPOSITION_START_TAG, EditorState, RootNode } from 'lexical'
import { realmPlugin } from '../../RealmWithPlugins'
import { createRootEditorSubscription$, maxLength$, SET_MARKDOWN_TAG } from '../core'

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
          const original = beforeComposition
          beforeComposition = null
          const size = rootNode.getTextContentSize()
          if (size > maxLength && size > original.read(() => rootNode.getTextContentSize())) {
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
