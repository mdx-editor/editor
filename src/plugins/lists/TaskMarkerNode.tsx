import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { ListItemNode, $isListNode } from '@lexical/list'
import { $create, $getState, $setState, createState, DecoratorNode, type LexicalEditor } from 'lexical'
import type * as Mdast from 'mdast'
import React from 'react'
import { useCellValue } from '@mdxeditor/gurx'
import type { LexicalExportVisitor } from '../../exportMarkdownFromLexical'
import { NESTED_EDITOR_UPDATED_COMMAND, readOnly$, useTranslation } from '../core'

const checked = createState('checked', { parse: (value) => value === true })

// Lexical's native checklist changes every sibling into a task and cannot represent numbering.
export class TaskMarkerNode extends DecoratorNode<React.JSX.Element> {
  $config() {
    return this.config('task-marker', { extends: DecoratorNode, stateConfigs: [checked] })
  }

  createDOM() {
    return document.createElement('span')
  }
  updateDOM() {
    return false
  }
  isInline() {
    return true
  }
  isChecked() {
    return $getState(this, checked)
  }
  getTextContent() {
    return this.isChecked() ? '[x] ' : '[ ] '
  }
  decorate(editor: LexicalEditor) {
    return <TaskMarker editor={editor} node={this} checkedValue={this.isChecked()} />
  }
}

// Converting a mixed list to a checklist gives each item its own native checkbox.
export function TaskMarkerPlugin() {
  const [editor] = useLexicalComposerContext()
  React.useEffect(
    () =>
      editor.registerNodeTransform(ListItemNode, (item) => {
        const list = item.getParent()
        if ($isListNode(list) && list.getListType() === 'check') {
          const marker = item.getChildren().find((child) => child instanceof TaskMarkerNode)
          if (!marker) return
          item.setChecked(marker.isChecked())
          marker.remove()
        }
      }),
    [editor]
  )
  return null
}

function TaskMarker({ editor, node, checkedValue }: { editor: LexicalEditor; node: TaskMarkerNode; checkedValue: boolean }) {
  const readOnly = useCellValue(readOnly$)
  const t = useTranslation()
  return (
    <input
      type="checkbox"
      aria-label={t('lists.task', 'Task')}
      disabled={readOnly}
      checked={checkedValue}
      onChange={(event) => {
        const value = event.currentTarget.checked
        if (editor.isEditable())
          editor.update(
            () => {
              if (node.isAttached()) $setState(node, checked, value)
            },
            {
              onUpdate: () => {
                if (editor._parentEditor) editor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
              }
            }
          )
      }}
    />
  )
}

export function $createTaskMarkerNode(value: boolean) {
  return $setState($create(TaskMarkerNode), checked, value)
}

// A marker can move outside its list item when the user removes list formatting.
export const LexicalTaskMarkerVisitor: LexicalExportVisitor<TaskMarkerNode, Mdast.Text> = {
  testLexicalNode: (node) => node instanceof TaskMarkerNode,
  visitLexicalNode({ lexicalNode, mdastParent, actions }) {
    actions.appendToParent(mdastParent, { type: 'text', value: lexicalNode.getTextContent() })
  }
}
