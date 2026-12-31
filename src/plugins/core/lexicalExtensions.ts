import { buildEditorFromExtensions, getPeerDependencyFromEditor, InitialStateExtension, NestedEditorExtension } from '@lexical/extension'
import { HistoryExtension, HistoryState, HistoryStateEntry, SharedHistoryExtension } from '@lexical/history'
import { ReactExtension } from '@lexical/react/ReactExtension'
import { ReactProviderExtension } from '@lexical/react/ReactProviderExtension'
import {
  AnyLexicalExtensionArgument,
  CAN_REDO_COMMAND as canRedo,
  CAN_UNDO_COMMAND as canUndo,
  COMMAND_PRIORITY_LOW,
  configExtension,
  CreateEditorArgs,
  defineExtension,
  EditorThemeClasses,
  FOCUS_COMMAND,
  HISTORIC_TAG,
  InitialEditorStateType,
  LineBreakNode,
  LexicalEditor,
  LexicalEditorWithDispose,
  ParagraphNode,
  RootNode,
  TabNode,
  TextNode
} from 'lexical'
import { sanitizeStyle } from './htmlSanitization'

// Direct stack updates during focus changes bypass HistoryExtension's availability signals.
// oxlint-disable-next-line typescript/no-deprecated
export const CAN_UNDO_COMMAND = canUndo
// oxlint-disable-next-line typescript/no-deprecated
export const CAN_REDO_COMMAND = canRedo

export type EditorHistoryMode = 'none' | 'root-shared' | 'nested-shared' | 'nested-external' | 'table-local'

export interface ExtensionEditorConfig {
  name: string
  namespace: string
  nodes: CreateEditorArgs['nodes']
  theme?: EditorThemeClasses
  editable?: boolean
  parentEditor?: LexicalEditor
  historyMode: EditorHistoryMode
  historyState?: HistoryState
  initialEditorState?: InitialEditorStateType
  onError?: (error: Error) => void
}

const editorsWithSharedHistory = new WeakSet<LexicalEditor>()
const editorHistoryStates = new WeakMap<LexicalEditor, HistoryState>()
const extensionBuiltinNodes = new Set<unknown>([RootNode, TextNode, LineBreakNode, TabNode, ParagraphNode])
const meaningfulHistoryEntries = new WeakMap<HistoryState, HistoryStateEntry | null>()

function externalHistoryExtension(historyState: HistoryState) {
  return configExtension(HistoryExtension, {
    createInitialHistoryState: () => historyState,
    disabled: false
  })
}

function isAncestorEditor(candidate: LexicalEditor, editor: LexicalEditor): boolean {
  for (let parent = editor._parentEditor; parent; parent = parent._parentEditor) {
    if (parent === candidate) return true
  }
  return false
}

/** @internal */
export function createExtensionEditor({
  name,
  namespace,
  nodes,
  theme,
  editable = true,
  parentEditor,
  historyMode,
  historyState,
  initialEditorState,
  onError = (error) => {
    throw error
  }
}: ExtensionEditorConfig): LexicalEditorWithDispose {
  const dependencies: AnyLexicalExtensionArgument[] = [
    ReactProviderExtension,
    configExtension(ReactExtension, { contentEditable: null }),
    configExtension(InitialStateExtension, {
      setOptions: { tag: HISTORIC_TAG },
      updateOptions: { tag: HISTORIC_TAG }
    })
  ]

  if (parentEditor) {
    dependencies.push(
      configExtension(NestedEditorExtension, {
        $getParentEditor: () => parentEditor,
        inheritEditableFromParent: true
      })
    )
  }

  if (historyMode === 'nested-shared') {
    dependencies.push(SharedHistoryExtension)
  } else if (historyMode === 'root-shared' || historyMode === 'nested-external') {
    if (!historyState) {
      throw new Error(`${historyMode} requires a historyState`)
    }
    dependencies.push(externalHistoryExtension(historyState))
  } else if (historyMode === 'table-local') {
    dependencies.push(configExtension(HistoryExtension, { disabled: false }))
  }

  const editorExtension = defineExtension({
    name,
    namespace,
    // InitialStateExtension already declares Lexical's built-ins. Filtering
    // them here also prevents Vite's optimized extension bundle from seeing
    // the same built-in constructor through two module facades.
    nodes: nodes?.filter((node) => !extensionBuiltinNodes.has(node)),
    theme,
    editable,
    $initialEditorState: initialEditorState,
    onError,
    dependencies
  })

  const editor = buildEditorFromExtensions(editorExtension)
  const historyDependency = getPeerDependencyFromEditor<typeof HistoryExtension>(editor, HistoryExtension.name)
  const editorHistoryState = historyDependency?.output.historyState.value
  if (editorHistoryState) {
    editorHistoryStates.set(editor, editorHistoryState)
  }

  // Legacy React history plugins registered after the caller's initial
  // import. The configured InitialStateExtension uses HISTORIC_TAG to keep
  // initial root/nested/table content out of Undo and Redo.
  if (editorHistoryState) {
    if (!meaningfulHistoryEntries.has(editorHistoryState)) {
      meaningfulHistoryEntries.set(editorHistoryState, editorHistoryState.current)
    }
  }

  const unregisterHistoryFocusGuard = editorHistoryState
    ? editor.registerUpdateListener(({ dirtyElements, dirtyLeaves, tags }) => {
        const current = editorHistoryState.current
        if (tags.has(HISTORIC_TAG)) {
          meaningfulHistoryEntries.set(editorHistoryState, current)
          return
        }

        if (dirtyElements.size > 0 || dirtyLeaves.size > 0) {
          meaningfulHistoryEntries.set(editorHistoryState, current)
          return
        }

        const meaningfulEntry = meaningfulHistoryEntries.get(editorHistoryState)
        // Restoring a nested decorator can remount its editor and return focus to the parent.
        // Selection changes during that handoff must leave Redo intact.
        if (
          editorHistoryState.redoStack.length === 0 &&
          current?.editor === editor &&
          meaningfulEntry &&
          meaningfulEntry.editor !== editor &&
          // Saving a nested editor also saves its ancestors, which already records their previous state.
          !isAncestorEditor(meaningfulEntry.editor, editor)
        ) {
          // registerHistory treats a selection-only focus update as a merge,
          // even when it switches editors. Preserve the previous editor's
          // current state as an explicit boundary before accepting the newly
          // focused editor's baseline; otherwise sibling Undo skips edits.
          editorHistoryState.undoStack.push({ ...meaningfulEntry })
          editor.dispatchCommand(CAN_UNDO_COMMAND, true)
        }
        meaningfulHistoryEntries.set(editorHistoryState, current)
      })
    : () => undefined
  const availabilityTimers = new Set<ReturnType<typeof setTimeout>>()
  const unregisterHistoryAvailability = editorHistoryState
    ? editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          // Availability commands are emitted by the editor that mutates the
          // shared state. Replay them after active-editor React effects attach
          // so a focus switch observes changes made by a sibling/table editor.
          const timer = setTimeout(() => {
            availabilityTimers.delete(timer)
            editor.dispatchCommand(CAN_UNDO_COMMAND, editorHistoryState.undoStack.length > 0)
            editor.dispatchCommand(CAN_REDO_COMMAND, editorHistoryState.redoStack.length > 0)
          })
          availabilityTimers.add(timer)
          return false
        },
        COMMAND_PRIORITY_LOW
      )
    : () => undefined

  // Markdown import keeps unsafe styles out of text nodes. Serialized state (the Lexical clipboard
  // format, a custom initial state) can still carry one, and Lexical writes it to the DOM as it is.
  const unregisterTextStyleSanitizer = editor.registerNodeTransform(TextNode, (node) => {
    const style = node.getStyle()
    if (style === '') {
      return
    }
    const { css, dropped } = sanitizeStyle(style)
    if (dropped) {
      node.setStyle(css)
    }
  })

  const dispose = editor.dispose.bind(editor)
  let disposed = false
  editor.dispose = () => {
    if (disposed) {
      return
    }
    disposed = true
    availabilityTimers.forEach(clearTimeout)
    availabilityTimers.clear()
    unregisterHistoryAvailability()
    unregisterHistoryFocusGuard()
    unregisterTextStyleSanitizer()
    dispose()
  }

  if (historyMode === 'root-shared') {
    editorsWithSharedHistory.add(editor)
  }
  return editor
}

/** @internal */
export function editorHasSharedHistory(editor: LexicalEditor): boolean {
  return editorsWithSharedHistory.has(editor)
}

/** @internal */
export function ensureHistoryBaseline(editor: LexicalEditor) {
  const history = editorHistoryStates.get(editor)
  // A table action or cell save can precede any selection in the parent.
  if (history && !history.current) history.current = { editor, editorState: editor.getEditorState() }
}

/** @internal */
export function editorUsesHistoryState(editor: LexicalEditor, historyState: HistoryState): boolean {
  return editorHistoryStates.get(editor) === historyState
}

/**
 * Removes uncommitted history entries belonging to a nested editor from a
 * shared HistoryState right before committing that nested editor's content to
 * its parent editor, so the same edit is not recorded twice in Undo/Redo.
 * @internal
 */
export function collapseNestedEditorHistory(nestedEditor: LexicalEditor, parentEditor: LexicalEditor, changed: boolean): void {
  const historyState = editorHistoryStates.get(nestedEditor)
  if (!historyState || historyState !== editorHistoryStates.get(parentEditor)) {
    return
  }
  const previousDepth = historyState.undoStack.length
  historyState.undoStack = historyState.undoStack.filter((entry) => entry.editor !== nestedEditor)
  if (changed) return

  // With no parent write, the focus guard would put the departed editor back on the stack.
  if (historyState.current?.editor === nestedEditor) {
    historyState.current = { editor: parentEditor, editorState: parentEditor.getEditorState() }
    meaningfulHistoryEntries.set(historyState, historyState.current)
  }
  if (previousDepth && !historyState.undoStack.length) nestedEditor.dispatchCommand(CAN_UNDO_COMMAND, false)
}
