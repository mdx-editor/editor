import { highlightMarkFromMarkdown, highlightMarkToMarkdown } from 'mdast-util-highlight-mark'
import { highlightMark } from 'micromark-extension-highlight-mark'
import { gfmStrikethroughFromMarkdown, gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { fromMarkdown } from 'mdast-util-from-markdown'
import * as fc from 'fast-check'
import { propertyOptions, propertyTestOptions } from './property'
import { LinkNode, $createLinkNode } from '@lexical/link'
import { $createListItemNode, $createListNode, ListItemNode, ListNode } from '@lexical/list'
import { gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item'
import React from 'react'
import { render } from '@testing-library/react'
import {
  $createNodeSelection,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getSelection,
  $getRoot,
  $setSelection,
  createEditor,
  DecoratorNode,
  EditorConfig,
  LexicalEditor,
  NodeKey,
  ParagraphNode,
  SerializedLexicalNode,
  Spread,
  TextNode
} from 'lexical'
import type * as Mdast from 'mdast'
import { describe, expect, it } from 'vite-plus/test'
import { MDXEditor, MDXEditorMethods } from '../'
import type { ExportMarkdownFromLexicalOptions, LexicalExportVisitor } from '../exportMarkdownFromLexical'
import { LexicalLinebreakVisitor } from '../plugins/core/LexicalLinebreakVisitor'
import { LexicalParagraphVisitor } from '../plugins/core/LexicalParagraphVisitor'
import { LexicalRootVisitor } from '../plugins/core/LexicalRootVisitor'
import { LexicalTextVisitor } from '../plugins/core/LexicalTextVisitor'
import { LexicalLinkVisitor } from '../plugins/link/LexicalLinkVisitor'
import { LexicalListItemVisitor } from '../plugins/lists/LexicalListItemVisitor'
import { LexicalListVisitor } from '../plugins/lists/LexicalListVisitor'
import { getSelectionAsMarkdown } from '../utils/lexicalHelpers'

type SerializedSelectionTestNode = Spread<
  {
    value: string
  },
  SerializedLexicalNode
>

class SelectionTestNode extends DecoratorNode<null> {
  __value: string

  static getType(): string {
    return 'selection-test'
  }

  static clone(node: SelectionTestNode): SelectionTestNode {
    return new SelectionTestNode(node.__value, node.__key)
  }

  static importJSON(serializedNode: SerializedSelectionTestNode): SelectionTestNode {
    return new SelectionTestNode(serializedNode.value)
  }

  constructor(value: string, key?: NodeKey) {
    super(key)
    this.__value = value
  }

  exportJSON(): SerializedSelectionTestNode {
    return { ...super.exportJSON(), value: this.__value }
  }

  createDOM(_config: EditorConfig): HTMLElement {
    return document.createElement('div')
  }

  updateDOM(): false {
    return false
  }

  decorate(): null {
    return null
  }

  getValue(): string {
    return this.getLatest().__value
  }
}

const SelectionTestVisitor: LexicalExportVisitor<SelectionTestNode, Mdast.Paragraph> = {
  testLexicalNode: (node): node is SelectionTestNode => node instanceof SelectionTestNode,
  visitLexicalNode: ({ lexicalNode, mdastParent, actions }) => {
    actions.appendToParent(mdastParent, {
      type: 'paragraph',
      children: [{ type: 'text', value: `consumer:${lexicalNode.getValue()}` }]
    })
  }
}

const baseVisitors = [
  LexicalRootVisitor,
  LexicalParagraphVisitor,
  LexicalTextVisitor,
  LexicalLinebreakVisitor,
  LexicalLinkVisitor,
  LexicalListVisitor,
  LexicalListItemVisitor
]

function createSelectionEditor() {
  return createEditor({
    namespace: 'selection-markdown-test',
    nodes: [ParagraphNode, TextNode, LinkNode, ListNode, ListItemNode, SelectionTestNode],
    onError(error) {
      throw error
    }
  })
}

function exportParams(
  overrides: Partial<Omit<ExportMarkdownFromLexicalOptions, 'root'>> = {}
): Omit<ExportMarkdownFromLexicalOptions, 'root'> {
  return {
    visitors: baseVisitors,
    toMarkdownExtensions: [gfmTaskListItemToMarkdown()],
    toMarkdownOptions: {},
    jsxComponentDescriptors: [],
    jsxIsAvailable: false,
    ...overrides
  }
}

function readSelection(editor: LexicalEditor) {
  return editor.getEditorState().read(
    () => {
      const selection = $getSelection()
      if (!selection) {
        return null
      }
      return selection.getNodes().map((node) => node.getKey())
    },
    { editor }
  )
}

describe('getSelectionMarkdown public method', () => {
  it('returns empty string when no selection', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown="Hello World" />)

    expect(ref.current?.getSelectionMarkdown()).toBe('')
  })

  it('returns empty string for empty markdown', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown="" />)

    expect(ref.current?.getSelectionMarkdown()).toBe('')
  })

  it('method exists and is callable', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown="Test content" />)

    expect(ref.current?.getSelectionMarkdown).toBeDefined()
    expect(typeof ref.current?.getSelectionMarkdown).toBe('function')
  })
})

function characters(text: string, formats: string[]) {
  // Markdown markers move past edge spaces, so compare formatting on visible characters only.
  return Array.from(text, (char) => ({ char, formats: char === ' ' || char === '\u00a0' ? [] : formats.toSorted() }))
}

function selectedCharacters(node: Mdast.Nodes, formats: string[] = []): ReturnType<typeof characters> {
  if (node.type === 'text') return characters(node.value, formats)
  if (node.type === 'inlineCode') return characters(node.value, [...formats, 'inlineCode'])
  if (!('children' in node)) throw new Error('Unexpected selection node ' + node.type)
  if (node.type !== 'root' && node.type !== 'paragraph') formats = [...formats, node.type === 'link' ? node.url : node.type]
  return node.children.flatMap((child) => selectedCharacters(child, formats))
}

const inlineFormats = {
  plain: [],
  bold: ['strong'],
  italic: ['emphasis'],
  both: ['strong', 'emphasis'],
  code: ['inlineCode'],
  link: ['/url'],
  strikethrough: ['delete'],
  highlight: ['highlight']
}

describe('getSelectionAsMarkdown', () => {
  it('does not insert literal markers when only the space before a bold word is selected', () => {
    const editor = createSelectionEditor()
    editor.update(
      () => {
        const plain = $createTextNode('first')
        const bold = $createTextNode(' second').toggleFormat('bold')
        $getRoot().append($createParagraphNode().append(plain, bold))
        plain.select().setTextNodeRange(plain, 0, bold, 1)
      },
      { discrete: true }
    )
    expect(getSelectionAsMarkdown(editor, exportParams())).toBe('first&#x20;')
  })

  it('exports exactly the selected characters in both directions across inline formats', propertyTestOptions, async () => {
    const inlineRun = fc.record({
      text: fc.constantFrom('some ', 'more', ' words', 'é', '中文', ' ', '\u00a0words', 'some\u00a0'),
      format: fc.constantFrom('plain', 'bold', 'italic', 'link', 'code', 'both', 'strikethrough', 'highlight')
    })
    await fc.assert(
      fc.property(fc.array(inlineRun, { minLength: 1, maxLength: 6 }), fc.nat(30), fc.nat(30), (runs, a, b) => {
        const fullText = runs.flatMap((run) => characters(run.text, inlineFormats[run.format]))
        const start = a % (fullText.length + 1)
        const end = b % (fullText.length + 1)
        const editor = createSelectionEditor()
        editor.update(
          () => {
            const paragraph = $createParagraphNode()
            $getRoot().append(paragraph)
            for (const { text, format } of runs) {
              const node = $createTextNode(text)
              if (format === 'link') paragraph.append($createLinkNode('/url').append(node))
              else if (format === 'both') paragraph.append(node.toggleFormat('bold').toggleFormat('italic'))
              else paragraph.append(format === 'plain' ? node : node.toggleFormat(format))
            }
          },
          { discrete: true }
        )
        function select(from: number, to: number) {
          editor.update(
            () => {
              const selection = $createRangeSelection()
              const nodes = $getRoot().getAllTextNodes()
              for (const [point, offset] of [
                [selection.anchor, from],
                [selection.focus, to]
              ] as const) {
                let remaining = offset
                for (const node of nodes) {
                  if (remaining <= node.getTextContentSize()) {
                    point.set(node.getKey(), remaining, 'text')
                    break
                  }
                  remaining -= node.getTextContentSize()
                }
              }
              $setSelection(selection)
            },
            { discrete: true }
          )
          return getSelectionAsMarkdown(
            editor,
            exportParams({ toMarkdownExtensions: [highlightMarkToMarkdown, gfmStrikethroughToMarkdown()] })
          )
        }
        const markdown = select(start, end)
        expect(select(end, start)).toBe(markdown)
        const parsed = fromMarkdown(markdown, {
          extensions: [highlightMark(), gfmStrikethrough()],
          mdastExtensions: [highlightMarkFromMarkdown, gfmStrikethroughFromMarkdown()]
        })
        expect(selectedCharacters(parsed), markdown).toEqual(fullText.slice(Math.min(start, end), Math.max(start, end)))
      }),
      propertyOptions
    )
  })

  it('clips partial text and preserves selected boundary whitespace', () => {
    const editor = createSelectionEditor()

    editor.update(
      () => {
        const text = $createTextNode('zero  bravo  tail')
        $getRoot().append($createParagraphNode().append(text))
        text.select(4, 13)
      },
      { discrete: true }
    )

    expect(getSelectionAsMarkdown(editor, exportParams())).toBe('&#x20; bravo &#x20;')
  })

  it('clips formatted and linked text instead of expanding to whole nodes', () => {
    const editor = createSelectionEditor()
    let boldKey = ''
    let linkTextKey = ''

    editor.update(
      () => {
        const paragraph = $createParagraphNode()
        const bold = $createTextNode('boldness').toggleFormat('bold')
        const linkText = $createTextNode('linked text')
        paragraph.append(bold, $createTextNode(' and '), $createLinkNode('https://example.com').append(linkText))
        $getRoot().append(paragraph)
        boldKey = bold.getKey()
        linkTextKey = linkText.getKey()
        bold.select(0, 4)
      },
      { discrete: true }
    )

    expect(getSelectionAsMarkdown(editor, exportParams())).toBe('**bold**')

    editor.update(
      () => {
        const range = $createRangeSelection()
        range.anchor.set(linkTextKey, 1, 'text')
        range.focus.set(linkTextKey, 6, 'text')
        $setSelection(range)
      },
      { discrete: true }
    )

    expect(boldKey).not.toBe('')
    expect(getSelectionAsMarkdown(editor, exportParams())).toBe('[inked](https://example.com)')
  })

  it('normalizes forward and backward multi-block selections to document order', () => {
    const editor = createSelectionEditor()
    let firstKey = ''
    let secondKey = ''

    editor.update(
      () => {
        const first = $createTextNode('alpha')
        const second = $createTextNode('bravo')
        $getRoot().append($createParagraphNode().append(first), $createParagraphNode().append(second))
        firstKey = first.getKey()
        secondKey = second.getKey()
      },
      { discrete: true }
    )

    const select = (backward: boolean) => {
      editor.update(
        () => {
          const range = $createRangeSelection()
          const start = { key: firstKey, offset: 2 }
          const end = { key: secondKey, offset: 3 }
          const anchor = backward ? end : start
          const focus = backward ? start : end
          range.anchor.set(anchor.key, anchor.offset, 'text')
          range.focus.set(focus.key, focus.offset, 'text')
          $setSelection(range)
        },
        { discrete: true }
      )
      return getSelectionAsMarkdown(editor, exportParams())
    }

    expect(select(false)).toBe('pha\n\nbra')
    expect(select(true)).toBe('pha\n\nbra')
  })

  it('supports structural NodeSelection and keeps editor-local Markdown options isolated', () => {
    const firstEditor = createSelectionEditor()
    const secondEditor = createSelectionEditor()

    for (const editor of [firstEditor, secondEditor]) {
      editor.update(
        () => {
          const list = $createListNode('bullet').append($createListItemNode().append($createTextNode('item')))
          $getRoot().append(list)
          const selection = $createNodeSelection()
          selection.add(list.getKey())
          $setSelection(selection)
        },
        { discrete: true }
      )
    }

    expect(getSelectionAsMarkdown(firstEditor, exportParams({ toMarkdownOptions: { bullet: '+' } }))).toBe('+ item')
    expect(getSelectionAsMarkdown(secondEditor, exportParams({ toMarkdownOptions: { bullet: '-' } }))).toBe('- item')
  })

  it('inherits consumer node registration, uses its visitor, and does not mutate the source or visitor array', () => {
    const editor = createSelectionEditor()
    let sourceUpdateCount = 0

    editor.update(
      () => {
        const node = new SelectionTestNode('payload')
        $getRoot().append(node)
        const selection = $createNodeSelection()
        selection.add(node.getKey())
        $setSelection(selection)
      },
      { discrete: true }
    )

    const unregister = editor.registerUpdateListener(() => {
      sourceUpdateCount += 1
    })
    const sourceState = editor.getEditorState()
    const sourceSelection = readSelection(editor)
    const prioritizedTextVisitor = { ...LexicalTextVisitor, priority: 100 }
    const visitors = [LexicalRootVisitor, LexicalParagraphVisitor, prioritizedTextVisitor, SelectionTestVisitor]
    const originalVisitorOrder = [...visitors]
    const params = exportParams({ visitors })

    expect(getSelectionAsMarkdown(editor, params)).toBe('consumer:payload')
    expect(getSelectionAsMarkdown(editor, params)).toBe('consumer:payload')
    expect(editor.getEditorState()).toBe(sourceState)
    expect(readSelection(editor)).toEqual(sourceSelection)
    expect(sourceUpdateCount).toBe(0)
    expect(visitors).toEqual(originalVisitorOrder)
    unregister()
  })

  it('fails synchronously when selected content has no export visitor', () => {
    const editor = createSelectionEditor()

    editor.update(
      () => {
        const node = new SelectionTestNode('unsupported')
        $getRoot().append(node)
        const selection = $createNodeSelection()
        selection.add(node.getKey())
        $setSelection(selection)
      },
      { discrete: true }
    )

    expect(() => getSelectionAsMarkdown(editor, exportParams())).toThrow('no lexical visitor found for selection-test')
  })

  it('returns empty for a collapsed range', () => {
    const editor = createSelectionEditor()

    editor.update(
      () => {
        const text = $createTextNode('content')
        $getRoot().append($createParagraphNode().append(text))
        text.select(2, 2)
      },
      { discrete: true }
    )

    expect(getSelectionAsMarkdown(editor, exportParams())).toBe('')
  })
})
