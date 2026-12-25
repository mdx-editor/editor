import { $createListItemNode, $isListItemNode, $isListNode, ListItemNode, ListNode } from '@lexical/list'
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { $getNodeByKey, $getState, $setState, createState, type LexicalEditor, mergeRegister } from 'lexical'
import { useEffect } from 'react'

// A nested-list wrapper must contain only the list. Lexical discards its other
// children during removal and indentation, so keep following blocks in a sibling.
const continuation = createState('mdxContinuation', { parse: (value) => value === true, resetOnCopyNode: true })

export function $createContinuation() {
  return $setState($createListItemNode(), continuation, true)
}

export function $isContinuation(item: ListItemNode) {
  const previous = item.getPreviousSibling()
  return $getState(item, continuation) && $isListItemNode(previous) && $isListNode(previous.getFirstChild())
}

function $syncMarkers(editor: LexicalEditor, list: ListNode) {
  const element = editor.getElementByKey(list.getKey())
  if (!element) return
  const items = list.getChildren().filter($isListItemNode)
  const hasContinuation = items.some($isContinuation)
  if (!hasContinuation && !element.hasAttribute('data-mdx-continuations')) return
  element.toggleAttribute('data-mdx-continuations', hasContinuation)
  let number = list.getStart()
  for (const item of items) {
    const li = editor.getElementByKey(item.getKey())
    if (!li) continue
    const part = $isContinuation(item)
    li.toggleAttribute('data-mdx-continuation', part)
    if (part) {
      li.removeAttribute('role')
      li.removeAttribute('aria-checked')
      li.removeAttribute('tabindex')
    }
    if (list.getListType() === 'number') {
      // Lexical counts the continuation as an item even though it has no marker.
      if (li.getAttribute('value') !== String(number)) li.setAttribute('value', String(number))
      if (!part && !$isListNode(item.getFirstChild())) number++
    }
  }
}

export function ListContinuationPlugin() {
  const [editor] = useLexicalComposerContext()
  useEffect(
    () =>
      mergeRegister(
        editor.registerNodeTransform(ListItemNode, (item) => {
          if ($getState(item, continuation) && !$isContinuation(item)) $setState(item, continuation, false)
        }),
        editor.registerMutationListener(
          ListItemNode,
          (changes) => {
            editor.getEditorState().read(() => {
              const lists = new Set<ListNode>()
              for (const key of changes.keys()) {
                const parent = $getNodeByKey(key)?.getParent()
                if ($isListNode(parent)) lists.add(parent)
              }
              for (const list of lists) $syncMarkers(editor, list)
            })
          },
          { skipInitialization: false }
        )
      ),
    [editor]
  )
  return null
}
