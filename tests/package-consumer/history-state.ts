import { historyState$, realmPlugin } from '@mdxeditor/editor'

// Check the packed declarations from a custom plugin.
export const historyPlugin = realmPlugin<(undoDepth: number, redoDepth: number) => void>({
  postInit(realm, onReady) {
    const history = realm.getValue(historyState$)
    onReady?.(history.undoStack.length, history.redoStack.length)
  }
})
