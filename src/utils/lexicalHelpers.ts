import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $getSelection,
  $isRangeSelection,
  createEditor,
  isHTMLElement,
  ElementNode,
  LexicalEditor,
  RangeSelection,
  TextNode
} from 'lexical'
import { $generateJSONFromSelectedNodes, $generateNodesFromSerializedNodes } from '@lexical/clipboard'
import { $isAtNodeEnd, createDOMRange } from '@lexical/selection'
import { tap } from './fp'
import { ExportMarkdownFromLexicalOptions, exportMarkdownFromLexical } from '../exportMarkdownFromLexical'

/**
 * Fetches a value from the Lexical editor read cycle.
 * @group Utils
 */
export function fromWithinEditorRead<T>(editor: LexicalEditor, fn: () => T): T {
  return editor.getEditorState().read(fn)
}

/**
 * Gets the selected node from the Lexical editor.
 * @group Utils
 */
export function getSelectedNode(selection: RangeSelection): TextNode | ElementNode | null {
  try {
    const anchor = selection.anchor
    const focus = selection.focus

    const anchorNode = selection.anchor.getNode()
    const focusNode = selection.focus.getNode()
    if (anchorNode === focusNode) {
      return anchorNode
    }
    const isBackward = selection.isBackward()
    if (isBackward) {
      // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- Lexical exposes Point instances as the structural PointType.
      return $isAtNodeEnd(focus) ? anchorNode : focusNode
    } else {
      // oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- Lexical exposes Point instances as the structural PointType.
      return $isAtNodeEnd(anchor) ? anchorNode : focusNode
    }
  } catch {
    return null
  }
}

function adjustedRectangle(rect: DOMRect, rootElement: HTMLElement) {
  // The dialog anchor is a fixed child of the editor wrapper. Measure the same
  // coordinate system because browsers disagree about size containers.
  const wrapper = rootElement.closest('.mdxeditor') ?? rootElement.parentElement
  const probe = rootElement.ownerDocument.createElement('span')
  probe.style.cssText = 'all: initial; position: fixed; visibility: hidden; pointer-events: none; top: 0; left: 0; width: 1px; height: 1px'
  wrapper?.append(probe)
  const origin = probe.getBoundingClientRect()
  probe.remove()
  const scaleX = origin.width || 1
  const scaleY = origin.height || 1
  return {
    top: Math.round((rect.top - origin.top) / scaleY),
    left: Math.round((rect.left - origin.left) / scaleX),
    width: Math.round(rect.width / scaleX),
    height: Math.round(rect.height / scaleY)
  }
}

/**
 * Gets the coordinates of the DOM element that renders the node with the given key.
 * @group Utils
 */
export function getNodeRectangle(editor: LexicalEditor, nodeKey: string) {
  const rootElement = editor.getRootElement()
  const element = editor.getElementByKey(nodeKey)
  if (rootElement === null || element === null) {
    return null
  }
  return adjustedRectangle(element.getBoundingClientRect(), rootElement)
}

/** @internal */
export function $getSavedSelectionRectangle(editor: LexicalEditor, selection: RangeSelection) {
  const { anchor, focus } = selection
  // The URL input owns the native selection. Rebuild the text range without moving focus.
  const root = editor.getRootElement()
  const start = $getNodeByKey(anchor.key)
  const end = $getNodeByKey(focus.key)
  if (!root || !start || !end) return null
  const range = createDOMRange(editor, start, anchor.offset, end, focus.offset)
  const rect = range?.getBoundingClientRect()
  if (!selection.isCollapsed()) return rect ? adjustedRectangle(rect, root) : null
  // Empty blocks can have no measurable caret range.
  const caret = rect?.height ? adjustedRectangle(rect, root) : getNodeRectangle(editor, anchor.key)
  return caret && { ...caret, width: 0 }
}

/**
 * Gets the coordinates of the selection in the Lexical editor.
 * @group Utils
 */
export function getSelectionRectangle(editor: LexicalEditor) {
  const selection = $getSelection()
  const nativeSelection = window.getSelection()
  const activeElement = document.activeElement

  const rootElement = editor.getRootElement()

  if (
    selection !== null &&
    nativeSelection !== null &&
    nativeSelection.rangeCount > 0 &&
    rootElement !== null &&
    rootElement.contains(nativeSelection.anchorNode) &&
    editor.isEditable()
  ) {
    const domRange = nativeSelection.getRangeAt(0)
    let rect

    if (nativeSelection.isCollapsed) {
      const caret = typeof domRange.getBoundingClientRect === 'function' ? domRange.getBoundingClientRect() : null
      if (caret?.height) return { ...adjustedRectangle(caret, rootElement), width: 0 }
      let node = nativeSelection.anchorNode
      if (node?.nodeType == 3) {
        node = node.parentNode
      }
      if (!isHTMLElement(node)) return null
      rect = node.getBoundingClientRect()
      rect.width = 0
    } else {
      if (nativeSelection.anchorNode === rootElement) {
        let inner: Element = rootElement
        while (inner.firstElementChild != null) {
          inner = inner.firstElementChild
        }
        rect = inner.getBoundingClientRect()
      } else {
        rect = domRange.getBoundingClientRect()
      }
    }

    return adjustedRectangle(rect, rootElement)
  } else if (activeElement?.className !== 'link-input') {
    return null
  }
  return null
}

/** @internal */
export function getStateAsMarkdown(editor: LexicalEditor, exportParams: Omit<ExportMarkdownFromLexicalOptions, 'root'>) {
  return tap({ markdown: '' }, (result) => {
    editor.getEditorState().read(() => {
      result.markdown = exportMarkdownFromLexical({ root: $getRoot(), ...exportParams })
    })
  }).markdown
}

/**
 * Gets the markdown representation of the current selection in the Lexical editor.
 * Returns an empty string if there is no selection or if the selection is collapsed.
 * Uses the same visitors and serialization options as the editor's full markdown export.
 * @group Utils
 */
export function getSelectionAsMarkdown(editor: LexicalEditor, exportParams: Omit<ExportMarkdownFromLexicalOptions, 'root'>): string {
  let temporaryEditor: LexicalEditor | null = null
  let selectedNodes: ReturnType<typeof $generateJSONFromSelectedNodes>['nodes'] = []
  let markdown = ''

  editor.getEditorState().read(
    () => {
      const selection = $getSelection()

      if (!selection || ($isRangeSelection(selection) && selection.isCollapsed()) || selection.getNodes().length === 0) {
        return
      }

      selectedNodes = $generateJSONFromSelectedNodes(editor, selection).nodes
      if (selectedNodes.length > 0) {
        // A no-config editor created in this context inherits the active editor's
        // complete registered node map, including consumer nodes and replacements.
        temporaryEditor = createEditor()
      }
    },
    { editor }
  )

  const selectedTreeEditor = temporaryEditor as LexicalEditor | null
  if (!selectedTreeEditor || selectedNodes.length === 0) {
    return ''
  }

  const exportResult: { error: unknown; failed: boolean } = { error: undefined, failed: false }

  selectedTreeEditor.update(
    () => {
      try {
        const root = $getRoot()
        const nodes = $generateNodesFromSerializedNodes(selectedNodes)
        let inlineContainer = $createParagraphNode()

        const appendInlineContainer = () => {
          if (!inlineContainer.isEmpty()) {
            root.append(inlineContainer)
            inlineContainer = $createParagraphNode()
          }
        }

        for (const node of nodes) {
          if (node.isInline()) {
            inlineContainer.append(node)
          } else {
            appendInlineContainer()
            root.append(node)
          }
        }
        appendInlineContainer()

        markdown = exportMarkdownFromLexical({ root, ...exportParams })
      } catch (error) {
        exportResult.failed = true
        exportResult.error = error
      }
    },
    { discrete: true, skipTransforms: true }
  )

  if (exportResult.failed) {
    throw exportResult.error
  }

  // Full-document export intentionally includes terminal line breaks. A
  // selection result is a fragment, so remove only those structural breaks.
  return markdown.replace(/\n+$/u, '')
}
