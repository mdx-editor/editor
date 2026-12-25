import { $getNodeByKey, type LexicalEditor, type NodeKey } from 'lexical'
import { $isCodeBlockNode } from '../codeblock/CodeBlockNode'
import { NESTED_EDITOR_UPDATED_COMMAND } from '../core'

export function changeCodeBlockLanguage(editor: LexicalEditor, key: NodeKey, language: string) {
  if (!editor.isEditable()) return
  editor.update(
    () => {
      const current = $getNodeByKey(key)
      if (!$isCodeBlockNode(current)) return
      current.setLanguage(language)
    },
    {
      onUpdate: () => {
        if (editor._parentEditor) editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
        // React replaces the code view when the language changes.
        setTimeout(() => {
          editor.getEditorState().read(() => {
            const updated = $getNodeByKey(key)
            if ($isCodeBlockNode(updated) && editor.isEditable()) updated.select()
          })
        })
      }
    }
  )
}

export function removeCodeBlock(editor: LexicalEditor, key: NodeKey) {
  if (!editor.isEditable()) return
  editor.update(
    () => {
      const current = $getNodeByKey(key)
      if ($isCodeBlockNode(current)) current.remove()
    },
    {
      onUpdate: () => {
        if (editor._parentEditor) editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
      }
    }
  )
}
