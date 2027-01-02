import { $addUpdateTag, LexicalEditor, SKIP_SCROLL_INTO_VIEW_TAG } from 'lexical'

/** Lexical's `focus()` takes no `preventScroll`, so an update around it has to ask for that. */
export function focusEditor(
  editor: LexicalEditor,
  callbackFn?: () => void,
  { preventScroll, ...options }: { defaultSelection?: 'rootStart' | 'rootEnd'; preventScroll?: boolean } = {}
) {
  if (!preventScroll) {
    editor.focus(callbackFn, options)
    return
  }
  editor.update(() => {
    $addUpdateTag(SKIP_SCROLL_INTO_VIEW_TAG)
    editor.focus(callbackFn, options)
  })
}
