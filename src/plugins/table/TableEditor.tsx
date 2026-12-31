import { renderPluginChildren } from '../core/renderPluginChildren'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import * as RadixPopover from '@radix-ui/react-popover'
import {
  isHTMLElement,
  $createParagraphNode,
  $getEditor,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isRootNode,
  BLUR_COMMAND,
  HISTORIC_TAG,
  CLEAR_HISTORY_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_LOW,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  DELETE_WORD_COMMAND,
  FOCUS_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
  LexicalEditor,
  LexicalEditorWithDispose,
  LexicalNode,
  NodeKey
} from 'lexical'
import * as Mdast from 'mdast'
import React from 'react'
import { exportLexicalTreeToMdast } from '../../exportMarkdownFromLexical'
import { importMdastTreeToLexical } from '../../importMarkdownToLexical'
import { $isTableNode, TableNode } from './TableNode'

import { mergeRegister } from '@lexical/utils'
import * as RadixToolbar from '@radix-ui/react-toolbar'
import classNames from 'classnames'
import styles from '../../styles/ui.module.css'
import { inlineContent } from '../../utils/inlineContent'
import { isMdastEqualIgnoringPositions } from '../../utils/mdastEquality'
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  activeEditor$,
  codeBlockEditorDescriptors$,
  defaultCodeBlockLanguage$,
  directiveDescriptors$,
  editorDirection$,
  popupContainer$,
  exportVisitors$,
  iconComponentFor$,
  importVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  toMarkdownExtensions$,
  tableCellEditorChildren$,
  readOnly$,
  rootEditor$,
  useTranslation,
  usedLexicalNodes$
} from '../core'
import { registerEditorFocus, useDeferredEditorSave } from '../core/editorFocus'
import { type UnsavedNode, hasUnsavedEdits, markAsSaved, registerUnsavedNodeReader } from '../core/unsavedNode'
import { useCellValues, useRealm } from '@mdxeditor/gurx'
import { CAN_REDO_COMMAND, CAN_UNDO_COMMAND, createExtensionEditor, ensureHistoryBaseline } from '../core/lexicalExtensions'

const AlignToTailwindClassMap = {
  center: styles.centeredCell,
  left: styles.leftAlignedCell,
  right: styles.rightAlignedCell
}

// A column without an alignment marker (`---`) uses the start edge, so it follows the editor direction.
// Explicit `:---` / `:---:` / `---:` markers keep their physical left, center and right.
const getAlignClassName = (align: Mdast.AlignType | undefined): string => (align ? AlignToTailwindClassMap[align] : styles.startAlignedCell)

function $getTableForUpdate(key: NodeKey) {
  const table = $getTableNodeByKey(key)
  if (table) ensureHistoryBaseline($getEditor())
  return table
}

function $getTableNodeByKey(key: NodeKey): TableNode | null {
  const node = $getNodeByKey(key)
  return $isTableNode(node) ? node : null
}

// With nothing left to delete in a direction, Lexical measures the deletion with the native
// Selection.modify, which moves the DOM caret and focus into the neighboring cell editor.
// The two cells then bounce focus between each other, which can loop forever and freeze the page.
function $isCollapsedAtCellEdge(isBackward: boolean): boolean {
  const selection = $getSelection()
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return false
  }
  let node: LexicalNode | null = selection.anchor.getNode()
  const edgeOffset = isBackward ? 0 : $isElementNode(node) ? node.getChildrenSize() : node.getTextContentSize()
  if (selection.anchor.offset !== edgeOffset) {
    return false
  }
  while (node !== null && !$isRootNode(node)) {
    if ((isBackward ? node.getPreviousSibling() : node.getNextSibling()) !== null) {
      return false
    }
    node = node.getParent()
  }
  return true
}

export interface TableEditorProps {
  parentEditor: LexicalEditor
  lexicalTable: TableNode
  mdastNode: Mdast.Table
}

export const TableEditor: React.FC<TableEditorProps> = ({ mdastNode, parentEditor, lexicalTable }) => {
  const tableKey = lexicalTable.getKey()
  const [activeCell, setActiveCell] = React.useState<[string, string] | null>(null)
  const [editorDirection, iconComponentFor, readOnly] = useCellValues(editorDirection$, iconComponentFor$, readOnly$)

  const setActiveCellWithBoundaries = React.useCallback(
    (cell: [number, number] | null) => {
      // The lexicalTable prop lags behind structural changes until the next render.
      const table = parentEditor.getEditorState().read(() => $getTableNodeByKey(tableKey))
      if (!table) return
      const rows = table.getMdastNode().children
      const rowCount = table.getRowCount()

      if (cell === null) {
        setActiveCell(null)
        return
      }
      let [colIndex, rowIndex] = cell

      // A row may contain fewer cells than the widest row in the table.
      if (colIndex < 0) {
        rowIndex--
        colIndex = (rows[rowIndex]?.children.length ?? 0) - 1
      }

      if (rowIndex > rowCount - 1) {
        setActiveCell(null)
        parentEditor.update(() => {
          const currentTable = $getTableNodeByKey(tableKey)
          if (!currentTable) {
            return
          }
          const nextSibling = currentTable.getNextSibling()
          if (nextSibling) {
            currentTable.selectNext()
          } else {
            const newParagraph = $createParagraphNode()
            currentTable.insertAfter(newParagraph)
            newParagraph.select()
          }
        })
        return
      }

      if (rowIndex < 0) {
        setActiveCell(null)
        parentEditor.update(() => {
          $getTableNodeByKey(tableKey)?.selectPrevious()
        })
        return
      }

      colIndex = Math.min(colIndex, rows[rowIndex].children.length - 1)
      setActiveCell([table.__columnKeys[colIndex], table.__rowKeys[rowIndex]])
    },
    [parentEditor, tableKey]
  )
  React.useEffect(() => {
    lexicalTable.focusEmitter.subscribe(setActiveCellWithBoundaries)
  }, [lexicalTable, setActiveCellWithBoundaries])

  const addRowToBottom = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      let nextCell: [number, number] | null = null
      parentEditor.update(
        () => {
          const currentTable = $getTableForUpdate(tableKey)
          if (!currentTable) {
            return
          }
          nextCell = [0, currentTable.getRowCount()]
          currentTable.addRowToBottom()
        },
        {
          onUpdate: () => {
            if (nextCell) {
              setActiveCellWithBoundaries(nextCell)
            }
          }
        }
      )
    },
    [parentEditor, tableKey, setActiveCellWithBoundaries]
  )

  // adds column to the right and focuses the top cell of it
  const addColumnToRight = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      let nextCell: [number, number] | null = null
      parentEditor.update(
        () => {
          const currentTable = $getTableForUpdate(tableKey)
          if (!currentTable) {
            return
          }
          nextCell = [currentTable.getColCount(), 0]
          currentTable.addColumnToRight()
        },
        {
          onUpdate: () => {
            if (nextCell) {
              setActiveCellWithBoundaries(nextCell)
            }
          }
        }
      )
    },
    [parentEditor, tableKey, setActiveCellWithBoundaries]
  )

  const [highlightedCoordinates, setHighlightedCoordinates] = React.useState<[number, number]>([-1, -1])

  const onTableMouseOver = React.useCallback((e: React.MouseEvent<HTMLTableElement>) => {
    let tableCell: HTMLElement | null = isHTMLElement(e.target) ? e.target : null

    while (tableCell && !['TH', 'TD'].includes(tableCell.tagName)) {
      if (tableCell === e.currentTarget) {
        return
      }

      tableCell = tableCell.parentElement
    }
    if (tableCell === null) {
      return
    }
    const tableRow = tableCell.parentElement!
    const tableContainer = tableRow.parentElement!
    const colIndex = tableContainer.tagName === 'TFOOT' ? -1 : Array.from(tableRow.children).indexOf(tableCell)
    const rowIndex = tableCell.tagName === 'TH' ? -1 : Array.from(tableRow.parentElement!.children).indexOf(tableRow)
    setHighlightedCoordinates([colIndex, rowIndex])
  }, [])

  const t = useTranslation()

  // remove tool cols in readOnly mode
  return (
    <table
      dir={editorDirection}
      className={styles.tableEditor}
      onMouseOver={onTableMouseOver}
      onMouseLeave={() => {
        setHighlightedCoordinates([-1, -1])
      }}
    >
      <colgroup>
        {readOnly ? null : <col />}

        {Array.from({ length: mdastNode.children[0].children.length }, (_, colIndex) => {
          const align = mdastNode.align ?? []
          const className = getAlignClassName(align[colIndex])
          return <col key={colIndex} className={className} />
        })}

        {readOnly ? null : <col />}
      </colgroup>

      {readOnly || (
        <thead>
          <tr>
            <th className={styles.tableToolsColumn}></th>
            {Array.from({ length: mdastNode.children[0].children.length }, (_, colIndex) => {
              return (
                <th key={colIndex} data-tool-cell={true}>
                  <ColumnEditor
                    {...{
                      setActiveCellWithBoundaries,
                      parentEditor,
                      colIndex,
                      highlightedCoordinates,
                      lexicalTable,
                      align: (mdastNode.align ?? [])[colIndex]
                    }}
                  />
                </th>
              )
            })}

            <th className={styles.tableToolsColumn} data-tool-cell={true}>
              <button
                className={styles.iconButton}
                type="button"
                title={t('table.deleteTable', 'Delete table')}
                onClick={(e) => {
                  e.preventDefault()
                  parentEditor.update(() => {
                    const currentTable = $getTableForUpdate(tableKey)
                    if (!currentTable) {
                      return
                    }
                    currentTable.selectNext()
                    currentTable.remove()
                  })
                }}
              >
                {iconComponentFor('delete_small')}
              </button>
            </th>
          </tr>
        </thead>
      )}

      <tbody>
        {mdastNode.children.map((row, rowIndex) => {
          const CellElement = rowIndex === 0 ? 'th' : 'td'
          return (
            <tr key={lexicalTable.__rowKeys[rowIndex]}>
              {readOnly || (
                <CellElement className={styles.toolCell} data-tool-cell={true}>
                  <RowEditor {...{ setActiveCellWithBoundaries, parentEditor, rowIndex, highlightedCoordinates, lexicalTable }} />
                </CellElement>
              )}
              {row.children.map((mdastCell, colIndex) => {
                return (
                  <Cell
                    align={mdastNode.align?.[colIndex]}
                    key={lexicalTable.__columnKeys[colIndex]}
                    contents={mdastCell.children}
                    setActiveCell={setActiveCellWithBoundaries}
                    {...{
                      rowIndex,
                      colIndex,
                      lexicalTable,
                      parentEditor,
                      focus:
                        !readOnly &&
                        activeCell !== null &&
                        activeCell[0] === lexicalTable.__columnKeys[colIndex] &&
                        activeCell[1] === lexicalTable.__rowKeys[rowIndex]
                    }}
                  />
                )
              })}
              {readOnly ||
                (rowIndex === 0 && (
                  <th rowSpan={lexicalTable.getRowCount()} data-tool-cell={true}>
                    <button
                      type="button"
                      className={styles.addColumnButton}
                      onClick={addColumnToRight}
                      aria-label={t('table.addColumn', 'Add a column')}
                      title={t('table.addColumn', 'Add a column')}
                    >
                      {iconComponentFor('add_column')}
                    </button>
                  </th>
                ))}
            </tr>
          )
        })}
      </tbody>
      {readOnly || (
        <tfoot>
          <tr>
            <th></th>
            <th colSpan={lexicalTable.getColCount()} data-tool-cell={true}>
              <button
                type="button"
                className={styles.addRowButton}
                onClick={addRowToBottom}
                aria-label={t('table.addRow', 'Add a row')}
                title={t('table.addRow', 'Add a row')}
              >
                {iconComponentFor('add_row')}
              </button>
            </th>
            <th></th>
          </tr>
        </tfoot>
      )}
    </table>
  )
}

export interface CellProps {
  parentEditor: LexicalEditor
  lexicalTable: TableNode
  contents: Mdast.PhrasingContent[]
  colIndex: number
  rowIndex: number
  align?: Mdast.AlignType
  setActiveCell: (cell: [number, number] | null) => void
  focus: boolean
}

const Cell: React.FC<CellProps> = ({ align, focus, setActiveCell, parentEditor, lexicalTable, contents, colIndex, rowIndex }) => {
  const rowLength = lexicalTable.getMdastNode().children[rowIndex].children.length
  const t = useTranslation()
  const tableKey = lexicalTable.getKey()
  const rowKey = lexicalTable.__rowKeys[rowIndex]
  const columnKey = lexicalTable.__columnKeys[colIndex]
  const realm = useRealm()
  const [
    importVisitors,
    exportVisitors,
    usedLexicalNodes,
    jsxComponentDescriptors,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    defaultCodeBlockLanguage,
    jsxIsAvailable,
    rootEditor,
    tableCellEditorChildren,
    extensions
  ] = useCellValues(
    importVisitors$,
    exportVisitors$,
    usedLexicalNodes$,
    jsxComponentDescriptors$,
    directiveDescriptors$,
    codeBlockEditorDescriptors$,
    defaultCodeBlockLanguage$,
    jsxIsAvailable$,
    rootEditor$,
    tableCellEditorChildren$,
    toMarkdownExtensions$
  )

  const [editor, setEditor] = React.useState<LexicalEditorWithDispose | null>(null)
  const deferSave = useDeferredEditorSave(realm, editor)

  React.useEffect(() => {
    const cellEditor = createExtensionEditor({
      name: '@mdxeditor/table-cell',
      nodes: usedLexicalNodes,
      namespace: 'TableCellEditor',
      parentEditor,
      historyMode: 'table-local',
      initialEditorState: () => {
        importMdastTreeToLexical({
          root: $getRoot(),
          mdastRoot: { type: 'root', children: [{ type: 'paragraph', children: contents }] },
          visitors: importVisitors,
          jsxComponentDescriptors,
          directiveDescriptors,
          codeBlockEditorDescriptors,
          defaultCodeBlockLanguage
        })
      }
    })
    // oxlint-disable-next-line react/set-state-in-effect -- The composer needs the editor created after commit and disposed on unmount.
    setEditor(cellEditor)
    return () => {
      if (realm.getValue(activeEditor$) === cellEditor) realm.pub(activeEditor$, rootEditor)
      cellEditor.dispose()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- Recreating the editor on configuration changes would discard local edits and history.
  }, [])

  const $exportContents = React.useCallback(
    (unsavedNode: UnsavedNode | null = null) =>
      inlineContent(
        exportLexicalTreeToMdast({
          root: $getRoot(),
          jsxComponentDescriptors,
          visitors: exportVisitors,
          jsxIsAvailable,
          addImportStatements: false,
          unsavedNode
        }),
        extensions
      ),
    [extensions, exportVisitors, jsxComponentDescriptors, jsxIsAvailable]
  )

  // Only a changed persisted source (e.g. parent Undo) replaces local content.
  // Rerenders and saves of other cells must not discard uncommitted typing.
  const persistedContents = React.useRef(contents)
  React.useEffect(() => {
    if (!editor || isMdastEqualIgnoringPositions(persistedContents.current, contents)) return
    persistedContents.current = contents
    markAsSaved(editor)
    const currentContents = editor.getEditorState().read(() => $exportContents())
    if (isMdastEqualIgnoringPositions(currentContents, contents)) return
    editor.update(
      () => {
        importMdastTreeToLexical({
          root: $getRoot().clear(),
          mdastRoot: { type: 'root', children: [{ type: 'paragraph', children: contents }] },
          visitors: importVisitors,
          jsxComponentDescriptors,
          directiveDescriptors,
          codeBlockEditorDescriptors,
          defaultCodeBlockLanguage
        })
      },
      { discrete: true, tag: [HISTORIC_TAG, SKIP_DOM_SELECTION_TAG] }
    )
    markAsSaved(editor)
    // The authoritative source replaced this cell, not its siblings. Its old
    // local Undo/Redo states are no longer a valid baseline for subsequent edits.
    // Clearing this cell must not publish its availability to an active parent.
    // The existing cell toolbar listeners use this same priority and were
    // registered first, so they still receive the local reset notifications.
    const stopAvailabilityPropagation = mergeRegister(
      editor.registerCommand(CAN_UNDO_COMMAND, () => true, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(CAN_REDO_COMMAND, () => true, COMMAND_PRIORITY_CRITICAL)
    )
    try {
      editor.dispatchCommand(CLEAR_HISTORY_COMMAND, undefined)
    } finally {
      stopAvailabilityPropagation()
    }
  }, [
    $exportContents,
    editor,
    contents,
    importVisitors,
    jsxComponentDescriptors,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    defaultCodeBlockLanguage
  ])

  // Runs in the parent editor. Returns null when there is nothing to save.
  const $getUnsavedCell = React.useCallback(
    (unsavedChild: UnsavedNode | null = null) => {
      const table = $getTableNodeByKey(tableKey)
      if (!editor || !table) return null
      const nextContents = editor.getEditorState().read(() => $exportContents(unsavedChild))
      // A blur may run after a row shift or parent undo but before React reconciles this cell.
      const row = table.__rowKeys.indexOf(rowKey)
      const column = table.__columnKeys.indexOf(columnKey)
      if (row < 0 || column < 0) return null
      const source = table.getMdastNode().children[row].children.at(column)?.children
      if (
        !source ||
        !isMdastEqualIgnoringPositions(source, persistedContents.current) ||
        isMdastEqualIgnoringPositions(source, nextContents)
      )
        return null
      return { table, row, column, nextContents }
    },
    [$exportContents, columnKey, editor, rowKey, tableKey]
  )

  const save = React.useCallback(() => {
    let changed = false
    parentEditor.update(
      () => {
        const unsavedCell = $getUnsavedCell()
        if (!unsavedCell) return
        const { table, row, column, nextContents } = unsavedCell
        ensureHistoryBaseline(parentEditor)
        table.updateCellContents(column, row, nextContents)
        persistedContents.current = nextContents
        if (editor) markAsSaved(editor)
        changed = true
      },
      {
        discrete: true,
        tag: SKIP_DOM_SELECTION_TAG,
        onUpdate: () => {
          if (changed) parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
        }
      }
    )
  }, [$getUnsavedCell, editor, parentEditor])

  const saveAndFocus = React.useCallback(
    (nextCell: [number, number] | null) => {
      save()
      setActiveCell(nextCell)
    },
    [save, setActiveCell]
  )

  React.useEffect(() => {
    if (!editor) {
      return undefined
    }
    return mergeRegister(
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (payload) => {
          payload.preventDefault()
          const nextCell: [number, number] = payload.shiftKey
            ? [colIndex - 1, rowIndex]
            : colIndex + 1 === rowLength
              ? [0, rowIndex + 1]
              : [colIndex + 1, rowIndex]
          saveAndFocus(nextCell)
          return true
        },
        COMMAND_PRIORITY_CRITICAL
      ),

      registerEditorFocus(realm, editor),
      registerUnsavedNodeReader(editor, (unsavedChild) =>
        parentEditor.getEditorState().read(() => {
          const unsavedCell = unsavedChild || hasUnsavedEdits(editor, () => $exportContents()) ? $getUnsavedCell(unsavedChild) : null
          if (!unsavedCell) return null
          const { table, row, column, nextContents } = unsavedCell
          const mdastNode = structuredClone(table.getMdastNode())
          mdastNode.children[row].children[column].children = nextContents
          return { key: tableKey, mdastNode }
        })
      ),
      editor.registerCommand(
        FOCUS_COMMAND,
        () => {
          setActiveCell([colIndex, rowIndex])
          return false
        },
        COMMAND_PRIORITY_LOW
      ),

      editor.registerCommand(
        KEY_ENTER_COMMAND,
        (payload) => {
          payload?.preventDefault()
          const nextCell: [number, number] = payload?.shiftKey ? [colIndex, rowIndex - 1] : [colIndex, rowIndex + 1]
          saveAndFocus(nextCell)
          return true
        },
        COMMAND_PRIORITY_CRITICAL
      ),

      editor.registerCommand(DELETE_CHARACTER_COMMAND, $isCollapsedAtCellEdge, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(DELETE_WORD_COMMAND, $isCollapsedAtCellEdge, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(DELETE_LINE_COMMAND, $isCollapsedAtCellEdge, COMMAND_PRIORITY_CRITICAL),

      editor.registerCommand(
        BLUR_COMMAND,
        (payload) => {
          const relatedTarget = isHTMLElement(payload.relatedTarget) ? payload.relatedTarget : null

          if (deferSave(relatedTarget)) return true
          saveAndFocus(null)
          return true
        },
        COMMAND_PRIORITY_EDITOR
      ),

      editor.registerCommand(
        NESTED_EDITOR_UPDATED_COMMAND,
        () => {
          // A late update, such as a finished upload, can arrive after the user
          // moved to another cell, which must stay active.
          if (focus) {
            saveAndFocus(null)
          } else {
            save()
          }
          return true
        },
        COMMAND_PRIORITY_EDITOR
      )
    )
  }, [
    $exportContents,
    $getUnsavedCell,
    colIndex,
    editor,
    focus,
    parentEditor,
    deferSave,
    rowIndex,
    rowLength,
    save,
    saveAndFocus,
    setActiveCell,
    realm,
    tableKey
  ])

  const CellElement = rowIndex === 0 ? 'th' : 'td'
  React.useEffect(() => {
    if (focus && editor) {
      editor.focus()
    }
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- Switching between th and td replaces the focused DOM subtree.
  }, [focus, editor, CellElement])
  return (
    <CellElement
      className={getAlignClassName(align)}
      data-active={focus}
      onClick={() => {
        setActiveCell([colIndex, rowIndex])
      }}
    >
      {editor && (
        <LexicalExtensionEditorComposer initialEditor={editor}>
          <RichTextPlugin
            contentEditable={<ContentEditable ariaLabel={t('table.cellEditor', 'Table cell')} />}
            placeholder={<div></div>}
            ErrorBoundary={LexicalErrorBoundary}
          />

          {renderPluginChildren(tableCellEditorChildren)}
        </LexicalExtensionEditorComposer>
      )}
    </CellElement>
  )
}

interface ColumnEditorProps {
  parentEditor: LexicalEditor
  lexicalTable: TableNode
  colIndex: number
  highlightedCoordinates: [number, number]
  setActiveCellWithBoundaries: (cell: [number, number] | null) => void
  align: Mdast.AlignType
}

const ColumnEditor: React.FC<ColumnEditorProps> = ({
  parentEditor,
  highlightedCoordinates,
  align,
  lexicalTable,
  colIndex,
  setActiveCellWithBoundaries
}) => {
  const tableKey = lexicalTable.getKey()
  const [popupContainer, editorDirection, iconComponentFor] = useCellValues(popupContainer$, editorDirection$, iconComponentFor$)

  const insertColumnOnSide = React.useCallback(
    (side: 'left' | 'right') => {
      const insertAfter = editorDirection === 'rtl' ? side === 'left' : side === 'right'
      const insertIndex = insertAfter ? colIndex + 1 : colIndex
      let inserted = false
      parentEditor.update(
        () => {
          const currentTable = $getTableForUpdate(tableKey)
          if (!currentTable) {
            return
          }
          currentTable.insertColumnAt(insertIndex)
          inserted = true
        },
        {
          onUpdate: () => {
            if (inserted) {
              setActiveCellWithBoundaries([insertIndex, 0])
            }
          }
        }
      )
    },
    [colIndex, editorDirection, parentEditor, setActiveCellWithBoundaries, tableKey]
  )

  const deleteColumnAt = React.useCallback(
    (column: number) => {
      parentEditor.update(() => {
        $getTableForUpdate(tableKey)?.deleteColumnAt(column)
      })
    },
    [parentEditor, tableKey]
  )

  const setColumnAlign = React.useCallback(
    (column: number, alignment: Mdast.AlignType) => {
      parentEditor.update(() => {
        $getTableForUpdate(tableKey)?.setColumnAlign(column, alignment)
      })
    },
    [parentEditor, tableKey]
  )

  const t = useTranslation()
  return (
    <RadixPopover.Root>
      <RadixPopover.PopoverTrigger
        className={styles.tableColumnEditorTrigger}
        data-active={highlightedCoordinates[0] === colIndex + 1}
        title={t('table.columnMenu', 'Column menu')}
      >
        {iconComponentFor('more_horiz')}
      </RadixPopover.PopoverTrigger>
      <RadixPopover.Portal container={popupContainer}>
        <RadixPopover.PopoverContent
          className={classNames(styles.tableColumnEditorPopoverContent)}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
          }}
          sideOffset={5}
          side="top"
        >
          <RadixToolbar.Root dir={editorDirection} className={styles.tableColumnEditorToolbar}>
            <RadixToolbar.ToggleGroup
              className={styles.toggleGroupRoot}
              onValueChange={(value) => {
                setColumnAlign(colIndex, value === 'left' || value === 'center' || value === 'right' ? value : null)
              }}
              value={align ?? ''}
              type="single"
              aria-label={t('table.textAlignment', 'Text alignment')}
            >
              <RadixToolbar.ToggleItem value="left" title={t('table.alignLeft', 'Align left')}>
                {iconComponentFor('format_align_left')}
              </RadixToolbar.ToggleItem>
              <RadixToolbar.ToggleItem value="center" title={t('table.alignCenter', 'Align center')}>
                {iconComponentFor('format_align_center')}
              </RadixToolbar.ToggleItem>
              <RadixToolbar.ToggleItem value="right" title={t('table.alignRight', 'Align right')}>
                {iconComponentFor('format_align_right')}
              </RadixToolbar.ToggleItem>
            </RadixToolbar.ToggleGroup>
            <RadixToolbar.Separator />
            <RadixToolbar.Button
              onClick={insertColumnOnSide.bind(null, 'left')}
              title={t('table.insertColumnLeft', 'Insert a column to the left of this one')}
            >
              {iconComponentFor('insert_col_left')}
            </RadixToolbar.Button>
            <RadixToolbar.Button
              onClick={insertColumnOnSide.bind(null, 'right')}
              title={t('table.insertColumnRight', 'Insert a column to the right of this one')}
            >
              {iconComponentFor('insert_col_right')}
            </RadixToolbar.Button>
            <RadixToolbar.Button onClick={deleteColumnAt.bind(null, colIndex)} title={t('table.deleteColumn', 'Delete this column')}>
              {iconComponentFor('delete_small')}
            </RadixToolbar.Button>
          </RadixToolbar.Root>
          <RadixPopover.Arrow className={styles.popoverArrow} />
        </RadixPopover.PopoverContent>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
interface RowEditorProps {
  parentEditor: LexicalEditor
  lexicalTable: TableNode
  rowIndex: number
  highlightedCoordinates: [number, number]
  setActiveCellWithBoundaries: (cell: [number, number] | null) => void
}

const RowEditor: React.FC<RowEditorProps> = ({
  parentEditor,
  highlightedCoordinates,
  lexicalTable,
  rowIndex,
  setActiveCellWithBoundaries
}) => {
  const tableKey = lexicalTable.getKey()
  const [popupContainer, editorDirection, iconComponentFor] = useCellValues(popupContainer$, editorDirection$, iconComponentFor$)

  const insertRowAt = React.useCallback(
    (row: number) => {
      let inserted = false
      parentEditor.update(
        () => {
          const currentTable = $getTableForUpdate(tableKey)
          if (!currentTable) {
            return
          }
          currentTable.insertRowAt(row)
          inserted = true
        },
        {
          onUpdate: () => {
            if (inserted) {
              setActiveCellWithBoundaries([0, row])
            }
          }
        }
      )
    },
    [parentEditor, setActiveCellWithBoundaries, tableKey]
  )

  const deleteRowAt = React.useCallback(
    (row: number) => {
      parentEditor.update(() => {
        $getTableForUpdate(tableKey)?.deleteRowAt(row)
      })
    },
    [parentEditor, tableKey]
  )

  const t = useTranslation()
  return (
    <RadixPopover.Root>
      <RadixPopover.PopoverTrigger
        className={styles.tableColumnEditorTrigger}
        data-active={highlightedCoordinates[1] === rowIndex}
        title={t('table.rowMenu', 'Row menu')}
      >
        {iconComponentFor('more_horiz')}
      </RadixPopover.PopoverTrigger>
      <RadixPopover.Portal container={popupContainer}>
        <RadixPopover.PopoverContent
          className={classNames(styles.tableColumnEditorPopoverContent)}
          onOpenAutoFocus={(e) => {
            e.preventDefault()
          }}
          sideOffset={5}
          side="bottom"
        >
          <RadixToolbar.Root dir={editorDirection} className={styles.tableColumnEditorToolbar}>
            <RadixToolbar.Button
              onClick={insertRowAt.bind(null, rowIndex)}
              title={t('table.insertRowAbove', 'Insert a row above this one')}
            >
              {iconComponentFor('insert_row_above')}
            </RadixToolbar.Button>
            <RadixToolbar.Button
              onClick={insertRowAt.bind(null, rowIndex + 1)}
              title={t('table.insertRowBelow', 'Insert a row below this one')}
            >
              {iconComponentFor('insert_row_below')}
            </RadixToolbar.Button>
            <RadixToolbar.Button onClick={deleteRowAt.bind(null, rowIndex)} title={t('table.deleteRow', 'Delete this row')}>
              {iconComponentFor('delete_small')}
            </RadixToolbar.Button>
          </RadixToolbar.Root>
          <RadixPopover.Arrow className={styles.popoverArrow} />
        </RadixPopover.PopoverContent>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
