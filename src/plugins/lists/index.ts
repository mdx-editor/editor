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
import { runWithSelection } from '../core/editorFocus'
import { TaskMarkerNode, LexicalTaskMarkerVisitor, TaskMarkerPlugin } from './TaskMarkerNode'
import { $isContinuation, ListContinuationPlugin } from './listContinuation'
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
  ListType
} from '@lexical/list'
import { $copyNode, $createParagraphNode, $isRootOrShadowRoot, LexicalCommand, LexicalNode, type ParagraphNode } from 'lexical'
import { $isListItemNode, $isListNode } from '@lexical/list'
import { $getSelection, $isRangeSelection, COMMAND_PRIORITY_BEFORE_CRITICAL, INDENT_CONTENT_COMMAND, type RangeSelection } from 'lexical'
import { TabIndentationPlugin } from '@lexical/react/LexicalTabIndentationPlugin.js'
import { CheckListPlugin } from '@lexical/react/LexicalCheckListPlugin.js'
import { ListPlugin } from '@lexical/react/LexicalListPlugin.js'

import { $findMatchingParent, $getNearestNodeOfType } from '@lexical/utils'

import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { gfmTaskListItemFromMarkdown, gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item'
import { Cell, Signal, withLatestFrom } from '@mdxeditor/gurx'
import { realmPlugin } from '../../RealmWithPlugins'

const ListTypeCommandMap = new Map<ListType, LexicalCommand<void>>([
  ['number', INSERT_ORDERED_LIST_COMMAND],
  ['bullet', INSERT_UNORDERED_LIST_COMMAND],
  ['check', INSERT_CHECK_LIST_COMMAND]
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
 * Converts the current selection to the specified list type. An empty string turns the selected items into paragraphs.
 * @group Lists
 */
export const applyListType$ = Signal<ListType | ''>((r) => {
  r.sub(r.pipe(applyListType$, withLatestFrom(activeEditor$)), ([listType, theEditor]) => {
    runWithSelection(theEditor, (editor) => {
      if (listType === '') {
        editor.update($removeSelectedItemsFromList)
      } else {
        editor.dispatchCommand(ListTypeCommandMap.get(listType)!, undefined)
      }
    })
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

function $hasOwnContent(item: LexicalNode): item is ListItemNode {
  return $isListItemNode(item) && !$isListNode(item.getFirstChild())
}

function $getSelectedItems(selection: RangeSelection): Set<ListItemNode> {
  // Splitting an ordered list changes the numbering of subsequent items, so process them in document order.
  const [start, end] = selection.isBackward() ? [selection.focus, selection.anchor] : [selection.anchor, selection.focus]
  const items = new Set<ListItemNode>()
  for (const node of [start.getNode(), ...selection.getNodes(), end.getNode()]) {
    const item = $getNearestNodeOfType(node, ListItemNode)
    if (item && $hasOwnContent(item)) items.add(item)
  }
  // A line selection can reach the next item without selecting any of its text.
  const last = $getNearestNodeOfType(end.getNode(), ListItemNode)
  if (last && end.offset === 0 && !last.isParentOf(start.getNode()) && !last.is(start.getNode())) {
    if (last.is(end.getNode()) || last.getFirstDescendant()?.is(end.getNode())) items.delete(last)
  }
  return items
}

// The paragraphs below a nested list have no marker, so they leave the list together with the item they follow.
function $getContinuations(item: ListItemNode): ListItemNode[] {
  const continuations: ListItemNode[] = []
  for (let level: LexicalNode | null | undefined = item; $isListItemNode(level); level = level.getParent()?.getParent()) {
    for (const sibling of level.getNextSiblings()) {
      if (!$isListItemNode(sibling)) break
      if ($isContinuation(sibling)) continuations.push(sibling)
      else if ($hasOwnContent(sibling)) break
    }
  }
  return continuations
}

function $getItemNumber(item: ListItemNode, list: ListNode): number {
  let number = list.getStart()
  for (const sibling of list.getChildren()) {
    if (sibling.is(item)) break
    if ($hasOwnContent(sibling) && !$isContinuation(sibling)) number++
  }
  return number
}

// List items can mix inline text and blocks. A paragraph can contain only the inline runs.
function $liftBlocks(paragraph: ParagraphNode, selection: RangeSelection) {
  const children = paragraph.getChildren()
  if (children.every((child) => child.isInline())) return
  // Inserting siblings can extend an element selection past the original boundary.
  const end = selection.isBackward() ? selection.anchor : selection.focus
  const boundaries = selection
    .getStartEndPoints()
    .filter((point) => point.key === paragraph.getKey())
    .map((point) => {
      const after = point.offset === children.length || (point === end && !selection.isCollapsed() && point.offset > 0)
      return { point, child: children[point.offset - (after ? 1 : 0)], after }
    })
  let last: LexicalNode = paragraph
  let run: ParagraphNode | null = paragraph
  for (const child of children) {
    if (!child.isInline()) {
      last = last.insertAfter(child)
      run = null
    } else if (run !== paragraph) {
      if (!run) {
        run = $copyNode(paragraph)
        last = last.insertAfter(run)
      }
      run.append(child)
    }
  }
  if (paragraph.isEmpty()) paragraph.remove()
  for (const { point, child, after } of boundaries) {
    point.set(child.getParentOrThrow().getKey(), child.getIndexWithinParent() + (after ? 1 : 0), 'element')
  }
}

function $replaceItemWithParagraph(item: ListItemNode, selection: RangeSelection): void {
  const paragraph = $createParagraphNode()
    .setTextStyle(selection.style)
    .setTextFormat(selection.format)
    .setFormat(item.getFormatType())
    .setDirection(item.getDirection())
    .setStyle(item.getStyle())
  // Lexical outdents before replacing the item, which can split several numbered lists.
  const starts = new Map<LexicalNode, number>()
  for (let level: LexicalNode | null = item; $isListItemNode(level);) {
    const list = level.getParent()
    if (!$isListNode(list)) break
    const next = level.getNextSibling()
    if (next && level.getPreviousSibling() && list.getListType() === 'number') {
      starts.set(next, $getItemNumber(level, list))
    }
    level = list.getParent()
  }
  item.replace(paragraph, true)
  $liftBlocks(paragraph, selection)
  for (const [next, start] of starts) {
    const rest = next.getParent()
    if ($isListNode(rest)) rest.setStart(start)
  }
}

// REMOVE_LIST_COMMAND removes the whole list, even when only some of its items are selected.
function $removeSelectedItemsFromList(): void {
  const selection = $getSelection()
  if (!$isRangeSelection(selection)) return
  const items = $getSelectedItems(selection)
  for (const item of Array.from(items)) {
    for (const continuation of $getContinuations(item)) items.add(continuation)
  }
  for (const item of items) $replaceItemWithParagraph(item, selection)
}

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
