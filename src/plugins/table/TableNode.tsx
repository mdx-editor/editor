import {
  DecoratorNode,
  DOMConversionMap,
  DOMConversionOutput,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  SerializedLexicalNode,
  Spread
} from 'lexical'
import * as Mdast from 'mdast'
import React, { JSX } from 'react'
import { uuidv4 } from '../../utils/uuid4'
import { noop } from '../../utils/fp'
import { isMdastEqualIgnoringPositions } from '../../utils/mdastEquality'
import { TableEditor } from './TableEditor'

/**
 * A serialized representation of a {@link TableNode}.
 * @group Table
 */
export type SerializedTableNode = Spread<
  {
    mdastNode: Mdast.Table
  },
  SerializedLexicalNode
>

const EMPTY_CELL: Mdast.TableCell = { type: 'tableCell', children: [] as Mdast.PhrasingContent[] }

type CoordinatesSubscription = (coords: [colIndex: number, rowIndex: number]) => void

function coordinatesEmitter() {
  let subscription: CoordinatesSubscription = noop
  return {
    publish: (coords: [colIndex: number, rowIndex: number]) => {
      subscription(coords)
    },
    subscribe: (cb: CoordinatesSubscription) => {
      subscription = cb
    }
  }
}

/**
 * A Lexical node that represents a markdown table.
 * Use {@link "$createTableNode"} to construct one.
 * @group Table
 */
export class TableNode extends DecoratorNode<JSX.Element> {
  /** @internal */
  __mdastNode: Mdast.Table

  // Keys follow logical rows and columns through history without entering the Markdown tree.
  /** @internal */
  __rowKeys: string[]
  /** @internal */
  __columnKeys: string[]

  /** @internal */
  focusEmitter = coordinatesEmitter()

  /** @internal */
  static getType(): string {
    return 'table'
  }

  /** @internal */
  static clone(node: TableNode): TableNode {
    const clone = new TableNode(undefined, node.__key)
    clone.__mdastNode = structuredClone(node.__mdastNode)
    clone.__rowKeys = [...node.__rowKeys]
    clone.__columnKeys = [...node.__columnKeys]
    return clone
  }

  /** @internal */
  static importJSON(serializedNode: SerializedTableNode): TableNode {
    return $createTableNode(serializedNode.mdastNode)
  }

  /** @internal */
  static importDOM(): DOMConversionMap | null {
    return {
      table: () => {
        return {
          conversion: $convertTableElement,
          priority: 3
        }
      }
    }
  }

  /** @internal */
  exportJSON(): SerializedTableNode {
    return {
      ...super.exportJSON(),
      mdastNode: structuredClone(this.__mdastNode)
    }
  }

  /**
   * Returns the mdast node that this node is constructed from.
   */
  getMdastNode(): Mdast.Table {
    return this.__mdastNode
  }

  /**
   * Returns the number of rows in the table.
   */
  getRowCount(): number {
    return this.__mdastNode.children.length
  }

  /**
   * Returns the number of columns in the table.
   */
  getColCount(): number {
    return this.__columnKeys.length
  }

  /**
   * Constructs a new {@link TableNode} with the specified MDAST table node as the object to edit.
   * See {@link https://github.com/micromark/micromark-extension-gfm-table | micromark/micromark-extension-gfm-table} for more information on the MDAST table node.
   */
  constructor(mdastNode?: Mdast.Table, key?: NodeKey) {
    super(key)
    this.__mdastNode = mdastNode ?? { type: 'table', children: [] }
    this.__rowKeys = this.__mdastNode.children.map(() => uuidv4())
    this.__columnKeys = Array.from(
      { length: this.__mdastNode.children.reduce((count, row) => Math.max(count, row.children.length), 0) },
      () => uuidv4()
    )
  }

  /** @internal */
  createDOM(): HTMLElement {
    return document.createElement('div')
  }

  /** @internal */
  updateDOM(): false {
    return false
  }

  /** @internal */
  updateCellContents(colIndex: number, rowIndex: number, children: Mdast.PhrasingContent[]): void {
    // Cell editors save on every blur and cell navigation. Marking the table
    // dirty for an unchanged cell would push an extra root Undo step.
    const currentChildren = this.getLatest().__mdastNode.children[rowIndex].children[colIndex].children
    if (isMdastEqualIgnoringPositions(currentChildren, children)) {
      return
    }
    const self = this.getWritable()
    const table = self.__mdastNode
    const row = table.children[rowIndex]
    const cells = row.children
    const cell = cells[colIndex]
    const cellsClone = Array.from(cells)
    const cellClone = { ...cell, children }
    const rowClone = { ...row, children: cellsClone }
    cellsClone[colIndex] = cellClone
    table.children[rowIndex] = rowClone
  }

  insertColumnAt(colIndex: number): void {
    const self = this.getWritable()
    const width = self.getColCount()
    self.__columnKeys.splice(colIndex, 0, uuidv4())
    const table = self.__mdastNode
    for (let rowIndex = 0; rowIndex < table.children.length; rowIndex++) {
      const row = table.children[rowIndex]
      const cells = row.children
      const cellsClone = Array.from(cells)
      const rowClone = { ...row, children: cellsClone }
      // Splice clamps the insertion index to the end of a shorter row.
      while (cellsClone.length < width) cellsClone.push(structuredClone(EMPTY_CELL))
      cellsClone.splice(colIndex, 0, structuredClone(EMPTY_CELL))
      table.children[rowIndex] = rowClone
    }

    if (table.align && table.align.length > 0) {
      while (table.align.length < width) table.align.push(null)
      table.align.splice(colIndex, 0, null)
    }
  }

  deleteColumnAt(colIndex: number): void {
    const self = this.getWritable()
    const table = self.__mdastNode
    for (let rowIndex = 0; rowIndex < table.children.length; rowIndex++) {
      const row = table.children[rowIndex]
      const cells = row.children
      const cellsClone = Array.from(cells)
      const rowClone = { ...row, children: cellsClone }
      cellsClone.splice(colIndex, 1)
      table.children[rowIndex] = rowClone
    }

    self.__columnKeys.splice(colIndex, 1)
    table.align?.splice(colIndex, 1)
  }

  insertRowAt(y: number): void {
    const self = this.getWritable()
    const table = self.__mdastNode
    const newRow: Mdast.TableRow = {
      type: 'tableRow',
      children: Array.from({ length: this.getColCount() }, () => structuredClone(EMPTY_CELL))
    }
    self.__rowKeys.splice(y, 0, uuidv4())
    table.children.splice(y, 0, newRow)
  }

  deleteRowAt(rowIndex: number): void {
    if (this.getRowCount() === 1) {
      this.selectNext()
      this.remove()
    } else {
      const self = this.getWritable()
      self.__rowKeys.splice(rowIndex, 1)
      self.__mdastNode.children.splice(rowIndex, 1)
    }
  }

  addRowToBottom(): void {
    this.insertRowAt(this.getRowCount())
  }

  addColumnToRight(): void {
    this.insertColumnAt(this.getColCount())
  }

  setColumnAlign(colIndex: number, align: Mdast.AlignType) {
    const self = this.getWritable()
    const table = self.__mdastNode
    table.align ??= []
    table.align[colIndex] = align
  }

  /** @internal */
  decorate(parentEditor: LexicalEditor): JSX.Element {
    return <TableEditor lexicalTable={this} mdastNode={this.__mdastNode} parentEditor={parentEditor} />
  }

  /**
   * Focuses the table cell at the specified coordinates.
   * Pass `undefined` to remove the focus.
   */
  select(coords?: [colIndex: number, rowIndex: number]): void {
    this.focusEmitter.publish(coords ?? [0, 0])
  }

  /** @internal */
  isInline(): false {
    return false
  }
}

/**
 * Returns true if the given node is a {@link TableNode}.
 * @group Table
 */
export function $isTableNode(node: LexicalNode | null | undefined): node is TableNode {
  return node instanceof TableNode
}

/**
 * Creates a {@link TableNode}. Use this instead of the constructor to follow the Lexical conventions.
 * @param mdastNode - The mdast node to create the {@link TableNode} from.
 * @group Table
 */
export function $createTableNode(mdastNode: Mdast.Table): TableNode {
  return new TableNode(mdastNode)
}

/**
 * Converts an HTML table element into a {@link TableNode}.
 * This function is used to transform a DOM table element into a format that can be used by Lexical.
 * It extracts the rows and cells from the table, converting them into MDAST-compatible nodes.
 *
 * @param element - The HTML table element to convert.
 * @returns A {@link DOMConversionOutput} containing the converted {@link TableNode}.
 * @group Table
 */
export function $convertTableElement(element: HTMLElement): DOMConversionOutput {
  const rows = Array.from(element.querySelectorAll('tr')).filter((row) => row.closest('table') === element)
  const children = rows.map((row) => {
    return {
      type: 'tableRow',
      children: Array.from(row.cells).map((cell) => {
        return {
          type: 'tableCell' as const,
          children: [
            {
              type: 'text' as const,
              value: cell.textContent
            }
          ]
        } satisfies Mdast.TableCell
      })
    } satisfies Mdast.TableRow
  })

  return {
    node: new TableNode({
      type: 'table',
      children
    })
  }
}
