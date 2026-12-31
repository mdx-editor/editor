import { Action } from '@mdxeditor/gurx'

// Consumers must not invalidate pending work when an app echoes the current draft.
export const markdownReplacement$ = Action()
