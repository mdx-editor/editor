import { readTableClipboard, readTableClipboardText } from './tableClipboard'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import * as RadixPopover from '@radix-ui/react-popover'
import {
  $createParagraphNode,
  $addUpdateTag,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isElementNode,
  $isRangeSelection,
  $isRootNode,
  BLUR_COMMAND,
  HISTORY_PUSH_TAG,
  HISTORY_MERGE_TAG,
  PASTE_COMMAND,
  PASTE_TAG,
  SKIP_DOM_SELECTION_TAG,
  HISTORIC_TAG,
  CLEAR_HISTORY_COMMAND,
  CAN_UNDO_COMMAND,
  CAN_REDO_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_LOW,
  COMMAND_PRIORITY_HIGH,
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
import React, { ElementType } from 'react'
import { exportLexicalTreeToMdast } from '../../exportMarkdownFromLexical'
import { importMdastTreeToLexical } from '../../importMarkdownToLexical'
import { $isTableNode, TableNode } from './TableNode'

import { mergeRegister } from '@lexical/utils'
import * as RadixToolbar from '@radix-ui/react-toolbar'
import classNames from 'classnames'
import styles from '../../styles/ui.module.css'
import { isPartOftheEditorUI } from '../../utils/isPartOftheEditorUI'
import { isMdastEqualIgnoringPositions } from '../../utils/mdastEquality'
import { uuidv4 } from '../../utils/uuid4'
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  codeBlockEditorDescriptors$,
  defaultCodeBlockLanguage$,
  directiveDescriptors$,
  editorDirection$,
  editorInFocus$,
  editorRootElementRef$,
  exportVisitors$,
  iconComponentFor$,
  importVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  tableCellEditorChildren$,
  readOnly$,
  rootEditor$,
  useTranslation,
  usedLexicalNodes$
} from '../core'
import { useCellValues, usePublisher } from '@mdxeditor/gurx'
import { createExtensionEditor } from '../core/lexicalExtensions'

/**
 * Returns the element type for the cell based on the rowIndex
 *
 * If the rowIndex is 0, it returns 'th' for the header cell
 * Otherwise, it returns 'td' for the data cell
 */
const getCellType = (rowIndex: number): ElementType => {
  if (rowIndex === 0) {
    return 'th'
  }
  return 'td'
}

const AlignToTailwindClassMap = {
  center: styles.centeredCell,
  left: styles.leftAlignedCell,
  right: styles.rightAlignedCell
}

// A column without an alignment marker (`---`) uses the start edge, so it follows the editor direction.
// Explicit `:---` / `:---:` / `---:` markers keep their physical left, center and right.
const getAlignClassName = (align: Mdast.AlignType | undefined): string => (align ? AlignToTailwindClassMap[align] : styles.startAlignedCell)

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
  const [activeCell, setActiveCell] = React.useState<[number, number] | null>(null)
  const [editorDirection, iconComponentFor, readOnly] = useCellValues(editorDirection$, iconComponentFor$, readOnly$)
  const getCellKey = React.useMemo(() => {
    return (cell: Mdast.TableCell & { __cacheKey?: string }) => {
      cell.__cacheKey ??= uuidv4()
      return cell.__cacheKey
    }
  }, [])

  const setActiveCellWithBoundaries = React.useCallback(
    (cell: [number, number] | null) => {
      // The lexicalTable prop lags behind structural changes until the next render.
      const [colCount, rowCount] = parentEditor.getEditorState().read(() => {
        const currentTable = $getTableNodeByKey(tableKey)
        return currentTable ? [currentTable.getColCount(), currentTable.getRowCount()] : [0, 0]
      })

      if (cell === null) {
        setActiveCell(null)
        return
      }
      let [colIndex, rowIndex] = cell

      // overflow columns
      if (colIndex > colCount - 1) {
        colIndex = 0
        rowIndex++
      }

      // underflow columns
      if (colIndex < 0) {
        colIndex = colCount - 1
        rowIndex -= 1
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

      setActiveCell([colIndex, rowIndex])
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
          const currentTable = $getTableNodeByKey(tableKey)
          if (!currentTable) {
            return
          }
          nextCell = [0, currentTable.getRowCount()]
          currentTable.addRowToBottom()
        },
        {
          onUpdate: () => {
            if (nextCell) {
              setActiveCell(nextCell)
            }
          }
        }
      )
    },
    [parentEditor, tableKey]
  )

  // adds column to the right and focuses the top cell of it
  const addColumnToRight = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      let nextCell: [number, number] | null = null
      parentEditor.update(
        () => {
          const currentTable = $getTableNodeByKey(tableKey)
          if (!currentTable) {
            return
          }
          nextCell = [currentTable.getColCount(), 0]
          currentTable.addColumnToRight()
        },
        {
          onUpdate: () => {
            if (nextCell) {
              setActiveCell(nextCell)
            }
          }
        }
      )
    },
    [parentEditor, tableKey]
  )

  const [highlightedCoordinates, setHighlightedCoordinates] = React.useState<[number, number]>([-1, -1])

  const onTableMouseOver = React.useCallback((e: React.MouseEvent<HTMLTableElement>) => {
    let tableCell = e.target as HTMLElement | null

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
                    const currentTable = $getTableNodeByKey(tableKey)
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
          const CellElement = getCellType(rowIndex)
          return (
            <tr key={rowIndex}>
              {readOnly || (
                <CellElement className={styles.toolCell} data-tool-cell={true}>
                  <RowEditor {...{ setActiveCellWithBoundaries, parentEditor, rowIndex, highlightedCoordinates, lexicalTable }} />
                </CellElement>
              )}
              {row.children.map((mdastCell, colIndex) => {
                return (
                  <Cell
                    align={mdastNode.align?.[colIndex]}
                    key={getCellKey(mdastCell)}
                    contents={mdastCell.children}
                    setActiveCell={setActiveCellWithBoundaries}
                    {...{
                      rowIndex,
                      colIndex,
                      lexicalTable,
                      parentEditor,
                      activeCell: readOnly ? [-1, -1] : activeCell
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
  activeCell: [number, number] | null
  setActiveCell: (cell: [number, number] | null) => void
  focus: boolean
}

const Cell: React.FC<Omit<CellProps, 'focus'>> = ({ align, ...props }) => {
  const { activeCell, setActiveCell } = props
  const isActive = activeCell?.[0] === props.colIndex && activeCell[1] === props.rowIndex

  const className = getAlignClassName(align)

  const CellElement = getCellType(props.rowIndex)

  return (
    <CellElement
      className={className}
      data-active={isActive}
      onClick={() => {
        setActiveCell([props.colIndex, props.rowIndex])
      }}
    >
      <CellEditor {...props} focus={isActive} />
    </CellElement>
  )
}

const CellEditor: React.FC<CellProps> = ({ focus, setActiveCell, parentEditor, lexicalTable, contents, colIndex, rowIndex }) => {
  const t = useTranslation()
  const tableKey = lexicalTable.getKey()
  const setEditorInFocus = usePublisher(editorInFocus$)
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
    tableCellEditorChildren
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
    tableCellEditorChildren$
  )

  const [editor, setEditor] = React.useState<LexicalEditorWithDispose | null>(null)
  const replacedByPaste = React.useRef(false)

  React.useEffect(() => {
    const editor = createExtensionEditor({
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
    setEditor(editor)
    return () => {
      editor.dispose()
    }
    // The editor owns the complete mount-time plugin/configuration snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Only a changed persisted source (e.g. parent Undo) replaces local content.
  // Rerenders and saves of other cells must not discard uncommitted typing.
  const persistedContents = React.useRef(contents)
  React.useEffect(() => {
    if (!editor || isMdastEqualIgnoringPositions(persistedContents.current, contents)) return
    persistedContents.current = contents
    const currentContents = editor.getEditorState().read(
      () =>
        (
          exportLexicalTreeToMdast({
            root: $getRoot(),
            jsxComponentDescriptors,
            visitors: exportVisitors,
            jsxIsAvailable,
            addImportStatements: false
          }).children.find((node) => node.type === 'paragraph') as Mdast.Paragraph | undefined
        )?.children ?? []
    )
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
    editor,
    contents,
    exportVisitors,
    importVisitors,
    jsxComponentDescriptors,
    jsxIsAvailable,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    defaultCodeBlockLanguage
  ])

  const save = React.useCallback(
    (mergeWithCurrentHistory = false) => {
      if (!editor || replacedByPaste.current) {
        return
      }
      editor.getEditorState().read(() => {
        const mdast = exportLexicalTreeToMdast({
          root: $getRoot(),
          jsxComponentDescriptors,
          visitors: exportVisitors,
          jsxIsAvailable,
          addImportStatements: false
        })
        const nextContents = mdast.children.find((node) => node.type === 'paragraph')?.children ?? []
        const sourceContents = parentEditor
          .getEditorState()
          .read(() => $getTableNodeByKey(tableKey)?.getMdastNode().children[rowIndex]?.children[colIndex]?.children)
        // A parent restore can commit before React reconciles the mounted editor.
        // A queued blur must not write that editor's stale content back over it.
        if (
          !isMdastEqualIgnoringPositions(sourceContents, persistedContents.current) ||
          isMdastEqualIgnoringPositions(sourceContents, nextContents)
        )
          return
        parentEditor.update(
          () => {
            const currentTable = $getTableNodeByKey(tableKey)
            if (!currentTable) {
              return
            }
            currentTable.updateCellContents(colIndex, rowIndex, nextContents)
            persistedContents.current = nextContents
          },
          { discrete: true, tag: mergeWithCurrentHistory ? [HISTORY_MERGE_TAG, SKIP_DOM_SELECTION_TAG] : SKIP_DOM_SELECTION_TAG }
        )
        parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
      })
    },
    [colIndex, editor, exportVisitors, jsxComponentDescriptors, jsxIsAvailable, parentEditor, rowIndex, tableKey]
  )

  React.useEffect(() => {
    if (!editor) return
    return editor.registerCommand(
      PASTE_COMMAND,
      (event, sourceEditor) => {
        // Commands bubble from editors inside a cell, such as editable inline
        // JSX. They must keep their own paste handling rather than replace it.
        if (sourceEditor !== editor || !editor.isEditable() || !('clipboardData' in event) || !event.clipboardData) return false
        const pasteAtCaret = () => {
          const text = readTableClipboardText(event.clipboardData!)
          const selection = $getSelection()
          if (text === null || !$isRangeSelection(selection)) return false
          // GFM cells cannot contain nested tables or multiple paragraphs.
          // Raw text uses inline line breaks, retaining the fallback content
          // through blur/save instead of dropping blocks after the first one.
          selection.insertRawText(text)
          $addUpdateTag(PASTE_TAG)
          event.preventDefault()
          return true
        }
        // Nested containers use shared history and separately persist their
        // contents. Keep their normal paste path instead of routing histories
        // or introducing export-only steps for a table-region operation.
        if (parentEditor._parentEditor) return pasteAtCaret()
        const cells = readTableClipboard(event.clipboardData)
        if (!cells || cells === 'rejected') return pasteAtCaret()
        const canPaste = parentEditor.getEditorState().read(() => $getTableNodeByKey(tableKey)?.canPasteCells(colIndex, rowIndex, cells))
        if (!canPaste) return pasteAtCaret()
        event.preventDefault()
        // A selection-only parent update establishes the native history
        // baseline without reading or writing Lexical history internals.
        parentEditor.update(
          () => {
            $getTableNodeByKey(tableKey)?.selectNext()
          },
          { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
        )
        // Include uncommitted anchor text in the baseline restored by Undo,
        // rather than adding a second parent-history entry before the paste.
        save(true)
        // A queued blur from this replaced editor must not overwrite the region.
        replacedByPaste.current = true
        setActiveCell(null)
        parentEditor.update(
          () => {
            $getTableNodeByKey(tableKey)?.pasteCells(colIndex, rowIndex, cells)
          },
          { discrete: true, tag: HISTORY_PUSH_TAG }
        )
        // The replaced cell has a fresh local history. Move focus to its parent
        // so immediate keyboard and toolbar Undo reach the one paste entry.
        parentEditor.focus()
        parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
        return true
      },
      COMMAND_PRIORITY_HIGH
    )
  }, [editor, parentEditor, tableKey, colIndex, rowIndex, save, setActiveCell])

  const saveAndFocus = React.useCallback(
    (nextCell: [number, number] | null) => {
      if (replacedByPaste.current) return
      save()
      setActiveCell(nextCell)
    },
    [save, setActiveCell]
  )

  React.useEffect(() => {
    if (!editor) {
      return
    }
    return mergeRegister(
      editor.registerCommand(
        KEY_TAB_COMMAND,
        (payload) => {
          payload.preventDefault()
          const nextCell: [number, number] = payload.shiftKey ? [colIndex - 1, rowIndex] : [colIndex + 1, rowIndex]
          saveAndFocus(nextCell)
          return true
        },
        COMMAND_PRIORITY_CRITICAL
      ),

      editor.registerCommand(
        FOCUS_COMMAND,
        (_, focusedEditor) => {
          if (focusedEditor === editor) setEditorInFocus(null)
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
          const relatedTarget = payload.relatedTarget as HTMLElement | null

          if (isPartOftheEditorUI(relatedTarget, rootEditor!.getRootElement()!)) {
            return false
          }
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
  }, [colIndex, editor, focus, rootEditor, rowIndex, save, saveAndFocus, setActiveCell, setEditorInFocus])

  React.useEffect(() => {
    if (focus && editor) {
      editor.focus()
    }
  }, [focus, editor])

  if (!editor) {
    return null
  }

  return (
    <LexicalExtensionEditorComposer initialEditor={editor}>
      <RichTextPlugin
        contentEditable={<ContentEditable ariaLabel={t('table.cellEditor', 'Table cell')} />}
        placeholder={<div></div>}
        ErrorBoundary={LexicalErrorBoundary}
      />

      {tableCellEditorChildren.map((Child, index) => (
        <Child key={index} />
      ))}
    </LexicalExtensionEditorComposer>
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
  const [editorRootElementRef, editorDirection, iconComponentFor] = useCellValues(
    editorRootElementRef$,
    editorDirection$,
    iconComponentFor$
  )

  const insertColumnOnSide = React.useCallback(
    (side: 'left' | 'right') => {
      const insertAfter = editorDirection === 'rtl' ? side === 'left' : side === 'right'
      const insertIndex = insertAfter ? colIndex + 1 : colIndex
      let inserted = false
      parentEditor.update(
        () => {
          const currentTable = $getTableNodeByKey(tableKey)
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
    (colIndex: number) => {
      parentEditor.update(() => {
        $getTableNodeByKey(tableKey)?.deleteColumnAt(colIndex)
      })
    },
    [parentEditor, tableKey]
  )

  const setColumnAlign = React.useCallback(
    (colIndex: number, align: Mdast.AlignType) => {
      parentEditor.update(() => {
        $getTableNodeByKey(tableKey)?.setColumnAlign(colIndex, align)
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
      <RadixPopover.Portal container={editorRootElementRef?.current}>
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
                setColumnAlign(colIndex, (value || null) as Mdast.AlignType)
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
  const [editorRootElementRef, editorDirection, iconComponentFor] = useCellValues(
    editorRootElementRef$,
    editorDirection$,
    iconComponentFor$
  )

  const insertRowAt = React.useCallback(
    (rowIndex: number) => {
      let inserted = false
      parentEditor.update(
        () => {
          const currentTable = $getTableNodeByKey(tableKey)
          if (!currentTable) {
            return
          }
          currentTable.insertRowAt(rowIndex)
          inserted = true
        },
        {
          onUpdate: () => {
            if (inserted) {
              setActiveCellWithBoundaries([0, rowIndex])
            }
          }
        }
      )
    },
    [parentEditor, setActiveCellWithBoundaries, tableKey]
  )

  const deleteRowAt = React.useCallback(
    (rowIndex: number) => {
      parentEditor.update(() => {
        $getTableNodeByKey(tableKey)?.deleteRowAt(rowIndex)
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
      <RadixPopover.Portal container={editorRootElementRef?.current}>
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
