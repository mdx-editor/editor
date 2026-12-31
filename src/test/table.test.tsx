import { getPeerDependencyFromEditor } from '@lexical/extension'
import { HistoryExtension } from '@lexical/history'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isParagraphNode,
  createEditor,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import * as Mdast from 'mdast'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { RealmWithPlugins } from '../RealmWithPlugins'
import { corePlugin, NESTED_EDITOR_UPDATED_COMMAND, rootEditor$ } from '../plugins/core'
import { TableEditor } from '../plugins/table/TableEditor'
import { $convertTableElement, $createTableNode, TableNode } from '../plugins/table/TableNode'
import { tablePlugin } from '../plugins/table'
import { inlineContent } from '../utils/inlineContent'

const tableMdast: Mdast.Table = {
  type: 'table',
  align: [null],
  children: [
    {
      type: 'tableRow',
      children: [{ type: 'tableCell', children: [{ type: 'text', value: 'Header' }] }]
    }
  ]
}

describe('table editor', () => {
  it('keeps nested HTML table text in its containing cell without adding rows or columns', () => {
    const table = document.createElement('table')
    table.innerHTML =
      '<thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>before<table><tr><td>inner</td></tr></table>after</td><td>C</td></tr></tbody>'
    const editor = createEditor({ nodes: [TableNode] })
    let rows!: Mdast.TableRow[]
    editor.update(() => {
      const { node } = $convertTableElement(table)
      if (!(node instanceof TableNode)) throw new Error('Expected a table')
      rows = node.getMdastNode().children
    })
    expect(rows.map((row) => row.children.map((cell) => cell.children))).toEqual([
      [[{ type: 'text', value: 'A' }], [{ type: 'text', value: 'B' }]],
      [[{ type: 'text', value: 'beforeinnerafter' }], [{ type: 'text', value: 'C' }]]
    ])
  })

  it('ignores delete actions from a stale table editor', async () => {
    const errors: Error[] = []
    const parentEditor = createEditor({
      namespace: 'stale-table-test',
      nodes: [TableNode],
      onError(error) {
        errors.push(error)
      }
    })
    let staleTable!: TableNode

    parentEditor.update(
      () => {
        staleTable = $createTableNode(tableMdast)
        $getRoot().append(staleTable)
      },
      { discrete: true }
    )
    parentEditor.update(
      () => {
        $getRoot().clear().append($createParagraphNode())
      },
      { discrete: true }
    )

    render(
      <RealmWithPlugins
        plugins={[
          corePlugin({
            initialMarkdown: '',
            contentEditableClassName: '',
            spellCheck: true,
            autoFocus: false,
            onChange: () => undefined,
            toMarkdownOptions: {},
            readOnly: false,
            iconComponentFor: () => <span />,
            translation: (_key, defaultValue) => defaultValue
          }),
          tablePlugin()
        ]}
      >
        <TableEditor lexicalTable={staleTable} mdastNode={tableMdast} parentEditor={parentEditor} />
      </RealmWithPlugins>
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Delete table' }))

    expect(errors).toEqual([])
  })

  it.each(['blur', 'nested editor update'])('adds a root Undo step only when a cell changed (%s)', async (trigger) => {
    let rootEditor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(
      <MDXEditor
        ref={ref}
        markdown={'| a | b |\n| - | - |\n| c | d |'}
        plugins={[
          {
            postInit: (realm) => {
              rootEditor = realm.getValue(rootEditor$)!
            }
          },
          tablePlugin()
        ]}
      />
    )
    await waitFor(() => {
      expect(container.querySelector('tbody td [contenteditable="true"]')).not.toBeNull()
    })
    const history = getPeerDependencyFromEditor<typeof HistoryExtension>(rootEditor, HistoryExtension.name)!.output.historyState.value
    const cellElement = container.querySelector<HTMLElement>('tbody td [contenteditable="true"]')!
    const cellEditor = getNearestEditorFromDOMNode(cellElement)!
    const saveCell = () => {
      act(() => {
        if (trigger === 'blur') {
          fireEvent.blur(cellElement, { relatedTarget: null })
        } else {
          cellEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
        }
      })
    }

    // History only pushes the previous state once it has recorded one.
    act(() => {
      rootEditor.update(
        () => {
          $getRoot().append($createParagraphNode().append($createTextNode('after')))
        },
        { discrete: true }
      )
    })
    const undoDepth = history.undoStack.length

    saveCell()
    expect(history.undoStack).toHaveLength(undoDepth)

    act(() => {
      cellEditor.update(
        () => {
          const paragraph = $getRoot().getFirstChildOrThrow()
          if (!$isParagraphNode(paragraph)) {
            throw new Error('Expected the cell to contain a paragraph')
          }
          paragraph.append($createTextNode('x'))
        },
        { discrete: true }
      )
    })
    saveCell()
    expect(history.undoStack).toHaveLength(undoDepth + 1)
    expect(ref.current!.getMarkdown()).toContain('| cx |')
  })

  it('keeps a line break in a cell', async () => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(<MDXEditor ref={ref} markdown={'| a |\n| - |\n| one |'} plugins={[tablePlugin()]} />)
    await waitFor(() => {
      expect(container.querySelector('tbody td [contenteditable="true"]')).not.toBeNull()
    })
    const cellEditor = getNearestEditorFromDOMNode(container.querySelector('tbody td [contenteditable="true"]')!)!
    act(() => {
      cellEditor.update(
        () => {
          const text = $getRoot().getFirstDescendant()!
          text.insertAfter($createTextNode('two'))
          text.insertAfter($createLineBreakNode())
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
    act(() => {
      cellEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
    })

    expect(ref.current!.getMarkdown()).toContain('| one&#xA;two |')
  })

  it('does not leave a backslash when a block with a hard break is flattened into a cell', () => {
    const root: Mdast.Root = {
      type: 'root',
      children: [
        {
          type: 'blockquote',
          children: [{ type: 'paragraph', children: [{ type: 'text', value: 'one' }, { type: 'break' }, { type: 'text', value: 'two' }] }]
        }
      ]
    }

    expect(inlineContent(root, [])).toEqual([{ type: 'text', value: '> one > two' }])
  })
})

describe('table column deletion', () => {
  beforeAll(() => {
    // Radix popper measures its content with ResizeObserver, which jsdom does not implement.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      }
    )
  })
  afterAll(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the alignment of the remaining columns', async () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={'| a | b | c |\n| :- | :-: | -: |\n| 1 | 2 | 3 |'} plugins={[tablePlugin()]} />)
    await waitFor(() => {
      expect(screen.getAllByTitle('Column menu')).toHaveLength(3)
    })

    const trigger = screen.getAllByTitle('Column menu')[0]
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByTitle('Delete this column'))

    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toBe('|  b  |  c |\n| :-: | -: |\n|  2  |  3 |')
    })
  })
})
