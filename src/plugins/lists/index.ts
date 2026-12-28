import { registerProseImports } from '../core/proseImport'
import {
  activeEditor$,
  addActivePlugin$,
  addComposerChild$,
  addExportVisitor$,
  addImportVisitor$,
  addLexicalNode$,
  addMdastExtension$,
  addNestedEditorChild$,
  addSyntaxExtension$,
  addToMarkdownExtension$,
  createActiveEditorSubscription$,
  currentSelection$
} from '../core'
import { TaskMarkerNode, LexicalTaskMarkerVisitor, TaskMarkerPlugin } from './TaskMarkerNode'
import { ListContinuationPlugin } from './listContinuation'
import { MdastListVisitor } from './MdastListVisitor'
import { MdastListItemVisitor } from './MdastListItemVisitor'
import { LexicalListVisitor } from './LexicalListVisitor'
import { LexicalListItemVisitor } from './LexicalListItemVisitor'
import {
  INSERT_CHECK_LIST_COMMAND,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  ListItemNode,
  ListNode,
  ListType,
  REMOVE_LIST_COMMAND
} from '@lexical/list'
import { $isRootOrShadowRoot, LexicalCommand, LexicalNode } from 'lexical'
import { $isListItemNode, $isListNode } from '@lexical/list'
import { $getSelection, $isRangeSelection, COMMAND_PRIORITY_BEFORE_CRITICAL, INDENT_CONTENT_COMMAND } from 'lexical'
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin.js'
import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin.js'
import { ListPlugin } from '@lexical/react/LexicalListPlugin.js'

import { $findMatchingParent, $getNearestNodeOfType } from '@lexical/utils'

import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { gfmTaskListItemFromMarkdown, gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item'
import { Cell, Signal, withLatestFrom } from '@mdxeditor/gurx'
import { realmPlugin } from '../../RealmWithPlugins'

const ListTypeCommandMap = new Map<ListType | '', LexicalCommand<void>>([
  ['number', INSERT_ORDERED_LIST_COMMAND],
  ['bullet', INSERT_UNORDERED_LIST_COMMAND],
  ['check', INSERT_CHECK_LIST_COMMAND],
  ['', REMOVE_LIST_COMMAND]
])

/**
 * The current list type in the editor.
 * @group Lists
 */
export const currentListType$ = Cell<ListType | ''>('', (r) => {
  r.sub(currentSelection$, (selection) => {
    if (!selection) {
      return
    }

    const anchorNode = selection.anchor.getNode()
    let element =
      anchorNode.getKey() === 'root'
        ? anchorNode
        : $findMatchingParent(anchorNode, (e) => {
            const parent = e.getParent()
            return parent !== null && $isRootOrShadowRoot(parent)
          })

    element ??= anchorNode.getTopLevelElementOrThrow()

    if ($isListNode(element)) {
      const parentList = $getNearestNodeOfType<ListNode>(anchorNode, ListNode)
      const type = parentList ? parentList.getListType() : element.getListType()
      r.pub(currentListType$, type)
    } else {
      r.pub(currentListType$, '')
    }
  })
})

/**
 * Converts the current selection to the specified list type.
 * @group Lists
 */
export const applyListType$ = Signal<ListType | ''>((r) => {
  r.sub(r.pipe(applyListType$, withLatestFrom(activeEditor$)), ([listType, theEditor]) => {
    theEditor?.dispatchCommand(ListTypeCommandMap.get(listType)!, undefined)
  })
})

/**
 * A plugin that adds support for markdown lists.
 * @group Lists
 */
export const listsPlugin = realmPlugin({
  init(realm) {
    const syntax = gfmTaskListItem()
    const mdast = gfmTaskListItemFromMarkdown()
    registerProseImports(syntax, mdast, MdastListVisitor, MdastListItemVisitor, ListItemNode, ListNode, TaskMarkerNode)
    realm.pubIn({
      [addActivePlugin$]: 'lists',
      [addMdastExtension$]: mdast,
      [addSyntaxExtension$]: syntax,
      [addImportVisitor$]: [MdastListVisitor, MdastListItemVisitor],
      [addLexicalNode$]: [ListItemNode, ListNode, TaskMarkerNode],
      [addExportVisitor$]: [LexicalListVisitor, LexicalListItemVisitor, LexicalTaskMarkerVisitor],
      [addToMarkdownExtension$]: gfmTaskListItemToMarkdown(),
      [addComposerChild$]: [TabIndentationPlugin, ListPlugin, CheckListPlugin, TaskMarkerPlugin, ListContinuationPlugin],
      [addNestedEditorChild$]: [TabIndentationPlugin, ListPlugin, CheckListPlugin, TaskMarkerPlugin, ListContinuationPlugin]
      // Note: intentionally not registered to addTableCellEditorChild$ — lists are not supported in table cells
    })
    realm.pub(createActiveEditorSubscription$, (editor) =>
      editor.registerCommand(INDENT_CONTENT_COMMAND, () => !$isIndentPermitted(), COMMAND_PRIORITY_BEFORE_CRITICAL)
    )
  }
})

function $getItemAbove(item: ListItemNode): LexicalNode | null {
  const wrapper = item.getParent()?.getParent()
  return item.getPreviousSibling() ?? ($isListItemNode(wrapper) ? $getItemAbove(wrapper) : null)
}

// Markdown can only nest an item under the one before it, so the first item of a list moves only together with its parent item.
function $isIndentPermitted(): boolean {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return true
  const items = new Set<LexicalNode | null>()
  for (const node of selection.getNodes()) {
    const item = $getNearestNodeOfType(node, ListItemNode)
    if (item && !$isListNode(item.getFirstChild())) items.add(item)
  }
  return Array.from(items)
    .filter($isListItemNode)
    .every((item) => item.getPreviousSibling() !== null || items.has($getItemAbove(item)))
}
