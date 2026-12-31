import * as fc from 'fast-check'
import { propertyOptions, propertyTestOptions } from './property'
import { $isTableNode } from '../plugins/table'
import { CAN_REDO_COMMAND, CAN_UNDO_COMMAND } from '@/plugins/core/lexicalExtensions'
import { act, render, waitFor } from '@testing-library/react'
import {
  $isTextNode,
  COMMAND_PRIORITY_CRITICAL,
  HISTORY_PUSH_TAG,
  BLUR_COMMAND,
  $createTextNode,
  $getRoot,
  REDO_COMMAND,
  UNDO_COMMAND,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { tablePlugin } from '../plugins/table'
import { toolbarPlugin } from '../plugins/toolbar'
import { UndoRedo } from '../plugins/toolbar/components/UndoRedo'
import { getPeerDependencyFromEditor } from '@lexical/extension'
import { HistoryExtension } from '@lexical/history'

const rangeRectDescriptor = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
beforeAll(() => {
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 100, 20) })
  vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
  vi.stubGlobal('DragEvent', class DragEvent extends Event {})
  vi.stubGlobal('ClipboardEvent', class ClipboardEvent extends Event {})
})
afterAll(() => {
  if (rangeRectDescriptor) Object.defineProperty(Range.prototype, 'getBoundingClientRect', rangeRectDescriptor)
  else Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function setup(markdown = '| a | b |\n| - | - |\n| c | d |', seedParent = true) {
  const ref = React.createRef<MDXEditorMethods>()
  const view = render(
    <MDXEditor ref={ref} markdown={markdown} plugins={[tablePlugin(), toolbarPlugin({ toolbarContents: () => <UndoRedo /> })]} />
  )
  const cells = () => Array.from(view.container.querySelectorAll<HTMLElement>('tbody [contenteditable="true"]'))
  await waitFor(() => {
    expect(cells().length).toBeGreaterThanOrEqual(4)
  })
  const editor = (index: number) => getNearestEditorFromDOMNode(cells()[index])!
  const parent = editor(0)._parentEditor!
  let root = parent
  while (root._parentEditor) root = root._parentEditor
  if (seedParent)
    act(() => {
      parent.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
  return { ...view, ref, cells, editor, parent, root }
}

function history(editor: LexicalEditor) {
  return getPeerDependencyFromEditor<typeof HistoryExtension>(editor, HistoryExtension.name)!.output.historyState.value
}

function command(editor: LexicalEditor, redo = false) {
  act(() => {
    editor.dispatchCommand(redo ? REDO_COMMAND : UNDO_COMMAND, undefined)
  })
}

function type(editor: LexicalEditor, text: string) {
  act(() => {
    editor.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true }
    )
    editor.update(
      () => {
        $getRoot().getLastDescendant()!.insertAfter($createTextNode(text))
      },
      { discrete: true, tag: HISTORY_PUSH_TAG }
    )
  })
}

const table = '| a | b |\n| - | - |\n| c | d |'
const cases = [{ name: 'root', markdown: table }]
function blur(editor: LexicalEditor) {
  act(() => {
    editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: null }))
  })
}
describe('table persisted-content reconciliation', () => {
  it('undoes each row and column addition in reverse order', propertyTestOptions, async () => {
    await fc.assert(
      fc.property(fc.array(fc.constantFrom('Add a row', 'Add a column'), { minLength: 1, maxLength: 4 }), async (actions) => {
        const { getByTitle, parent, ref } = await setup(table, false)
        const snapshots = [ref.current!.getMarkdown()]
        /* oxlint-disable no-await-in-loop -- Each step depends on the table after the previous commit. */
        for (const action of actions) {
          await act(async () => {
            getByTitle(action).click()
            await Promise.resolve()
          })
          const next = ref.current!.getMarkdown()
          expect(next).not.toBe(snapshots.at(-1))
          snapshots.push(next)
        }
        for (const previous of snapshots.slice(0, -1).toReversed()) {
          await act(async () => {
            parent.dispatchCommand(UNDO_COMMAND, undefined)
            await Promise.resolve()
          })
          expect(ref.current!.getMarkdown()).toBe(previous)
        }
        /* oxlint-enable no-await-in-loop */
      }),
      propertyOptions
    )
  })

  it.each(['Add a row', 'Add a column', 'Delete table'])('can undo and redo %s without a prior selection', async (action) => {
    const { getByTitle, parent, ref } = await setup(table, false)
    const before = ref.current!.getMarkdown()
    await act(async () => {
      getByTitle(action).click()
      await Promise.resolve()
    })
    const after = ref.current!.getMarkdown()
    expect(after).not.toBe(before)
    expect(history(parent).undoStack).toHaveLength(1)
    command(parent)
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toBe(before)
    })
    command(parent, true)
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toBe(after)
    })
  })

  it.each([
    { name: 'first cell', markdown: table, seedParent: false },
    { name: 'cell after root selection', markdown: table, seedParent: true }
  ])('restores mounted cells and Markdown after $name edit, blur, Undo and Redo', async ({ markdown, seedParent }) => {
    const { cells, editor, parent, root, ref } = await setup(markdown, seedParent)
    const before = ref.current!.getMarkdown()
    const mounted = editor(2)
    type(mounted, ' edited')
    blur(mounted)
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toContain('c edited')
    })
    const edited = ref.current!.getMarkdown()
    expect(history(parent).undoStack).toHaveLength(1)
    command(root)
    await waitFor(() => {
      expect({ text: cells()[2].textContent, markdown: ref.current!.getMarkdown() }).toEqual({ text: 'c', markdown: before })
    })
    expect(history(parent).redoStack).toHaveLength(1)
    // A later blur must not save the text which Undo just replaced.
    blur(editor(2))
    expect(ref.current!.getMarkdown()).toBe(before)
    expect(history(parent).redoStack).toHaveLength(1)
    command(root, true)
    await waitFor(() => {
      expect({ text: cells()[2].textContent, markdown: ref.current!.getMarkdown() }).toEqual({ text: 'c edited', markdown: edited })
    })
  })
  it.each(cases)('preserves unsaved sibling typing and local history during $name reconciliation', async ({ markdown }) => {
    const { cells, editor, root } = await setup(markdown)
    type(editor(2), ' committed')
    blur(editor(2))
    const sibling = editor(0)
    type(sibling, ' pending')
    command(root)
    await waitFor(() => {
      expect(cells()[2].textContent).toBe('c')
    })
    expect(cells()[0].textContent).toBe('a pending')
    expect(editor(0)).toBe(sibling)
    command(sibling)
    await waitFor(() => {
      expect(cells()[0].textContent).toBe('a')
    })
    command(sibling, true)
    await waitFor(() => {
      expect(cells()[0].textContent).toBe('a pending')
    })
    command(root, true)
    await waitFor(() => {
      expect(cells()[2].textContent).toBe('c committed')
    })
    expect(cells()[0].textContent).toBe('a pending')
    expect(editor(0)).toBe(sibling)
  })

  it('does not overwrite parent history availability while clearing a restored cell', async () => {
    const { cells, editor, root } = await setup('before\n\n' + table)
    act(() => {
      root.update(
        () => {
          const text = $getRoot().getFirstDescendant()
          if ($isTextNode(text)) text.setTextContent('changed')
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })
    type(editor(2), ' committed')
    blur(editor(2))
    const cellAvailability: boolean[] = []
    const removeCell = editor(2).registerCommand(
      CAN_UNDO_COMMAND,
      (value) => {
        cellAvailability.push(value)
        return false
      },
      COMMAND_PRIORITY_CRITICAL
    )
    const undoAvailability: boolean[] = []
    const redoAvailability: boolean[] = []
    const removeUndo = root.registerCommand(
      CAN_UNDO_COMMAND,
      (value) => {
        undoAvailability.push(value)
        return false
      },
      COMMAND_PRIORITY_CRITICAL
    )
    const removeRedo = root.registerCommand(
      CAN_REDO_COMMAND,
      (value) => {
        redoAvailability.push(value)
        return false
      },
      COMMAND_PRIORITY_CRITICAL
    )
    command(root)
    await waitFor(() => {
      expect(cells()[2].textContent).toBe('c')
    })
    expect(history(root).undoStack.length).toBeGreaterThan(0)
    expect(history(root).redoStack.length).toBeGreaterThan(0)
    expect(undoAvailability).not.toContain(false)
    expect(redoAvailability.at(-1)).toBe(true)
    expect(cellAvailability).toContain(false)
    removeCell()
    removeUndo()
    removeRedo()
  })

  it('does not let a retained blur overwrite an authoritative parent Undo before reconciliation', async () => {
    const { cells, editor, root, ref } = await setup()
    const before = ref.current!.getMarkdown()
    type(editor(2), ' committed')
    blur(editor(2))
    act(() => {
      root.dispatchCommand(UNDO_COMMAND, undefined)
      root.update(() => undefined, { discrete: true })
      editor(2).dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: null }))
    })
    await waitFor(() => {
      expect({ text: cells()[2].textContent, markdown: ref.current!.getMarkdown() }).toEqual({ text: 'c', markdown: before })
    })
  })
})

it.each([0, 1])('preserves pending edits and local history across insertion and deletion at row %i', async (row) => {
  const { editor, parent, cells, ref } = await setup('| same | b |\n| - | - |\n| same | d |')
  const original = editor(row * 2)
  type(original, ' edited')
  const shift = (insert: boolean) => {
    parent.update(
      () => {
        const node = $getRoot().getFirstChild()
        if (!$isTableNode(node)) throw Error('Missing table')
        if (insert) node.insertRowAt(row)
        else node.deleteRowAt(row)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  }
  act(() => {
    shift(true)
    original.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
  })
  expect(editor(row * 2 + 2)).toBe(original)
  expect(cells()[row * 2 + 2]).toHaveTextContent('same edited')
  expect(ref.current!.getMarkdown()).toContain('same edited')
  act(() => {
    shift(false)
  })
  expect(editor(row * 2)).toBe(original)
  command(original)
  await waitFor(() => {
    expect(cells()[row * 2].textContent).toBe('same')
  })
  command(original, true)
  await waitFor(() => {
    expect(cells()[row * 2].textContent).toBe('same edited')
  })
})

it('retains a body cell beyond the header width', async () => {
  const { editor, ref } = await setup('| a |\n| - |\n| b | c | d |')
  type(editor(3), ' edited')
  blur(editor(3))
  expect(ref.current!.getMarkdown()).toContain('d edited')
})

it('restores focus when a header cell moves into the body', async () => {
  const { cells, parent } = await setup()
  act(() => {
    cells()[0].focus()
  })
  await waitFor(() => {
    expect(cells()[0]).toHaveFocus()
  })
  act(() => {
    parent.update(
      () => {
        const tableNode = $getRoot().getFirstChild()
        if ($isTableNode(tableNode)) tableNode.insertRowAt(0)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  await waitFor(() => {
    expect(cells()[2]).toHaveFocus()
  })
})

it('keeps every pasted line when a cell is saved and reloaded', async () => {
  const { editor, cells, ref, unmount } = await setup()
  const cell = editor(2)
  act(() => {
    cell.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  const paste = new ClipboardEvent('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(paste, 'clipboardData', {
    value: {
      types: ['text/plain'],
      files: [],
      items: [],
      getData: (format: string) => (format === 'text/plain' ? ' one\ntwo\nthree' : '')
    }
  })
  await act(async () => {
    cells()[2].dispatchEvent(paste)
    // Lexical commits the paste in a microtask before blur reads the cell.
    await Promise.resolve()
  })
  blur(cell)
  const saved = ref.current!.getMarkdown()
  expect(saved).toContain('c one two three')
  unmount()
  const reloaded = await setup(saved)
  expect(reloaded.cells()[2]).toHaveTextContent('c one two three')
  expect(reloaded.cells()[3]).toHaveTextContent('d')
})

it('aligns new columns across uneven rows, deletion and undo', async () => {
  const { editor, parent, cells } = await setup('| a |\n| - |\n| b | c | d |')
  const original = editor(3)
  const change = (add: boolean) => {
    act(() => {
      parent.update(
        () => {
          const tableNode = $getRoot().getFirstChild()
          if (!$isTableNode(tableNode)) throw Error('Missing table')
          if (add) tableNode.addColumnToRight()
          else tableNode.deleteColumnAt(3)
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })
  }
  change(true)
  expect(cells()).toHaveLength(8)
  expect(editor(6)).toBe(original)
  change(false)
  expect(cells()).toHaveLength(6)
  expect(editor(5)).toBe(original)
  command(parent)
  await waitFor(() => {
    expect(cells()).toHaveLength(8)
  })
  expect(editor(6)).toBe(original)
})
