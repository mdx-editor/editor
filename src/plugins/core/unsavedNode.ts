import type { EditorState, LexicalEditor, NodeKey } from 'lexical'
import type * as Mdast from 'mdast'
import { isMdastEqualIgnoringPositions } from '../../utils/mdastEquality'

/** A decorator node with the text its nested editor has not saved to the parent editor yet. */
export interface UnsavedNode {
  key: NodeKey
  mdastNode: Mdast.Nodes
}

type UnsavedNodeReader = (unsavedChild: UnsavedNode | null) => UnsavedNode | null

const readers = new WeakMap<LexicalEditor, UnsavedNodeReader>()
const savedStates = new WeakMap<LexicalEditor, EditorState>()

/** Call this from an effect, after the nested editor has loaded its content. */
export function registerUnsavedNodeReader(editor: LexicalEditor, reader: UnsavedNodeReader): () => void {
  if (!savedStates.has(editor)) markAsSaved(editor)
  readers.set(editor, reader)
  return () => {
    if (readers.get(editor) === reader) readers.delete(editor)
  }
}

export function markAsSaved(editor: LexicalEditor) {
  savedStates.set(editor, editor.getEditorState())
}

/** Exporting can normalize the content, so a difference from the saved node does not mean that the user has edited it. */
export function hasUnsavedEdits(editor: LexicalEditor, $exportContent: () => Mdast.Nodes[]): boolean {
  const savedContent = savedStates.get(editor)?.read($exportContent)
  return !isMdastEqualIgnoringPositions(savedContent, editor.getEditorState().read($exportContent))
}

/** Walks up from a nested editor and returns the root editor's node with the unsaved text in it. Changes no editor. */
export function readUnsavedNode(editor: LexicalEditor | null): UnsavedNode | null {
  let unsavedNode: UnsavedNode | null = null
  while (editor?._parentEditor) {
    unsavedNode = readers.get(editor)?.(unsavedNode) ?? null
    editor = editor._parentEditor
  }
  return unsavedNode
}

// Both a save and a remount can change the draft without changing the active editor state.
export function draftDependencies(editor: LexicalEditor) {
  const inputs: unknown[] = []
  for (let current = editor; current._parentEditor; current = current._parentEditor) {
    inputs.push(current.getEditorState(), savedStates.get(current), readers.get(current))
  }
  return inputs
}
