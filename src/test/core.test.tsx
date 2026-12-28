import { runInNewContext } from 'node:vm'
import React from 'react'
import * as markdownImport from '../importMarkdownToLexical'
import * as markdownExport from '../exportMarkdownFromLexical'
import { listsPlugin } from '../plugins/lists'
import { expectTypeOf, describe, expect, it, test, vi } from 'vite-plus/test'
import {
  BoldItalicUnderlineToggles,
  toolbarPlugin,
  addImportVisitor$,
  addExportVisitor$,
  maxLengthPlugin,
  $isGenericHTMLNode,
  importVisitors$,
  codeBlockPlugin,
  codeMirrorPlugin,
  headingsPlugin,
  linkPlugin,
  MDXEditor,
  MDXEditorMethods,
  quotePlugin,
  thematicBreakPlugin
} from '../'
import { act, render } from '@testing-library/react'
import {
  $isRootNode,
  $getSelection,
  $isRangeSelection,
  $setCompositionKey,
  COMPOSITION_END_TAG,
  COMPOSITION_START_TAG,
  UNDO_COMMAND,
  getNearestEditorFromDOMNode,
  $createLineBreakNode,
  $createParagraphNode,
  $createTextNode,
  type LexicalNode,
  $getRoot,
  createEditor,
  ParagraphNode,
  TextNode,
  type TextFormatType
} from 'lexical'
import { $createQuoteNode, QuoteNode } from '@lexical/rich-text'
import {
  importMdastTreeToLexical,
  importMarkdownToLexical,
  type MarkdownParseOptions,
  type MdastImportVisitor
} from '../importMarkdownToLexical'
import { exportMarkdownFromLexical } from '../exportMarkdownFromLexical'
import { MdastRootVisitor } from '../plugins/core/MdastRootVisitor'
import { MdastParagraphVisitor } from '../plugins/core/MdastParagraphVisitor'
import { MdastTextVisitor } from '../plugins/core/MdastTextVisitor'
import { MdastBreakVisitor } from '../plugins/core/MdastBreakVisitor'
import { LexicalRootVisitor } from '../plugins/core/LexicalRootVisitor'
import { LexicalParagraphVisitor } from '../plugins/core/LexicalParagraphVisitor'
import { LexicalTextVisitor } from '../plugins/core/LexicalTextVisitor'
import { LexicalLinebreakVisitor } from '../plugins/core/LexicalLinebreakVisitor'
import { MdastBlockQuoteVisitor } from '../plugins/quote/MdastBlockQuoteVisitor'
import { LexicalQuoteVisitor } from '../plugins/quote/LexicalQuoteVisitor'
import { ListItemNode, ListNode } from '@lexical/list'
import { LexicalListItemVisitor } from '../plugins/lists/LexicalListItemVisitor'
import { LexicalListVisitor } from '../plugins/lists/LexicalListVisitor'
import { MdastListItemVisitor } from '../plugins/lists/MdastListItemVisitor'
import { MdastListVisitor } from '../plugins/lists/MdastListVisitor'
import { MdastCodeVisitor } from '../plugins/codeblock/MdastCodeVisitor'
import { CodeBlockVisitor } from '../plugins/codeblock/CodeBlockVisitor'
import { CodeBlockNode } from '../plugins/codeblock/CodeBlockNode'
import { $createLinkNode, LinkNode } from '@lexical/link'
import type * as Mdast from 'mdast'
import { MdastLinkVisitor } from '../plugins/link/MdastLinkVisitor'
import { IS_ITALIC, IS_UNDERLINE } from '../FormatConstants'

function testIdenticalMarkdown(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} />)
  const processedMarkdown = ref.current?.getMarkdown().trim()
  expect(processedMarkdown).toEqual(markdown.trim())
}

function openEditor(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown={markdown} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  // Whitespace moves out of the formatting, so only the other characters have to keep their format.
  const characters = () =>
    editor.getEditorState().read(() =>
      $getRoot()
        .getAllTextNodes()
        .flatMap((node) => Array.from(node.getTextContent(), (c) => [c, c.trim() && node.getFormat()]))
    )
  return { ref, editor, characters }
}

function $pointAt(offset: number) {
  for (const node of $getRoot().getAllTextNodes()) {
    if (offset <= node.getTextContentSize()) return [node, offset] as const
    offset -= node.getTextContentSize()
  }
  throw new Error('Offset out of range')
}

describe('markdown import export', () => {
  it('works with an empty string', () => {
    testIdenticalMarkdown('')
  })

  it('works with a simple paragraph', () => {
    testIdenticalMarkdown('Hello World')
  })

  it('works with a line break', () => {
    testIdenticalMarkdown(`Hello\nWorld`)
  })

  it.each([
    ['written with a backslash', 'one\\\ntwo', 'one\\\ntwo'],
    ['written with two spaces', 'one  \ntwo', 'one\\\ntwo'],
    ['at the end of a link', '[one\\\n](/a) two', '[one\\\n](/a) two'],
    ['at the end of a link that ends the paragraph', '[one\\\n](/a)', '[one\\\n](/a)'],
    ['next to another one in a link', '[one\\\n\\\ntwo](/a)', '[one\\\n\\\ntwo](/a)']
  ])('preserves a hard break %s after editing another paragraph', (_, input, output) => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(<MDXEditor ref={ref} markdown={input + '\n\nend'} plugins={[linkPlugin()]} />)
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd().insertText('!')
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })

    const saved = ref.current!.getMarkdown()
    expect(saved).toBe(output + '\n\nend!')
    const reopened = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={reopened} markdown={saved} plugins={[linkPlugin()]} />)
    expect(reopened.current!.getMarkdown()).toBe(saved)
  })

  it('keeps a line break in a heading that cannot contain a hard break', () => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(<MDXEditor ref={ref} markdown="### one" plugins={[headingsPlugin()]} />)
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
    act(() => {
      editor.update(
        () => {
          const text = $getRoot().getFirstDescendant()!
          text.insertAfter($createTextNode('two'))
          text.insertAfter($createLineBreakNode())
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })

    expect(ref.current!.getMarkdown()).toBe('### one&#xA;two')
  })

  it('exports consecutive line breaks as a paragraph break', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={'a\\\n\\\nb'} />)
    expect(ref.current?.getMarkdown().trim()).toEqual('a\n\nb')
  })

  it('keeps leading whitespace of the paragraph that follows consecutive line breaks', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={'a\\\n\\\n&#x20;b'} />)
    expect(ref.current?.getMarkdown().trim()).toEqual('a\n\n&#x20;b')
  })

  it('works with two paragraphs', () => {
    testIdenticalMarkdown(`Hello\n\nWorld`)
  })

  it('works with two whitespaces', () => {
    testIdenticalMarkdown(`Hello\n\nWorld`)
  })

  it('preserves empty lines inside blockquotes across lexical markdown round-trips', () => {
    const mdastVisitors = [MdastRootVisitor, MdastParagraphVisitor, MdastTextVisitor, MdastBreakVisitor, MdastBlockQuoteVisitor]
    const lexicalVisitors = [LexicalRootVisitor, LexicalParagraphVisitor, LexicalTextVisitor, LexicalLinebreakVisitor, LexicalQuoteVisitor]

    const editor = createEditor({
      namespace: 'test-editor',
      nodes: [ParagraphNode, TextNode, QuoteNode],
      onError(error) {
        throw error
      }
    })

    let exportedMarkdown = ''

    editor.update(() => {
      importMarkdownToLexical({
        root: $getRoot(),
        markdown: `> one
> two
>
> three`,
        visitors: mdastVisitors,
        syntaxExtensions: [],
        mdastExtensions: [],
        jsxComponentDescriptors: [],
        directiveDescriptors: [],
        codeBlockEditorDescriptors: [],
        defaultCodeBlockLanguage: ''
      })

      exportedMarkdown = exportMarkdownFromLexical({
        root: $getRoot(),
        visitors: lexicalVisitors,
        toMarkdownExtensions: [],
        toMarkdownOptions: {},
        jsxComponentDescriptors: [],
        jsxIsAvailable: false
      }).trim()
    })

    expect(exportedMarkdown).toEqual(`> one
> two
>
> three`)
  })

  it.each([
    ['nothing', () => [], '>'],
    [
      'formatted text and a link',
      () => [
        $createTextNode('run '),
        $createTextNode('npm').toggleFormat('bold'),
        $createTextNode(' or read '),
        $createLinkNode('/docs').append($createTextNode('the docs'))
      ],
      '> run **npm** or read [the docs](/docs)'
    ],
    ['a line break', () => [$createTextNode('one'), $createLineBreakNode(), $createTextNode('two')], '> one\\\n> two'],
    [
      'text around a paragraph',
      () => [
        $createTextNode('one '),
        $createTextNode('two').toggleFormat('bold'),
        $createParagraphNode().append($createTextNode('three')),
        $createTextNode('four')
      ],
      '> one **two**\n>\n> three\n>\n> four'
    ]
  ])('exports a blockquote created in the editor with %s', (_, $createChildren, markdown) => {
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(<MDXEditor ref={ref} markdown="" plugins={[linkPlugin(), quotePlugin()]} />)
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
    act(() => {
      editor.update(
        () => {
          $getRoot()
            .clear()
            .append($createQuoteNode().append(...$createChildren()))
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })

    expect(ref.current!.getMarkdown()).toBe(markdown)
  })

  it.each([
    ['blockquote', () => [$createQuoteNode().append($createTextNode('A')), $createQuoteNode().append($createTextNode('B'))], '> A\n>\n> B'],
    ['paragraph', () => [$createQuoteNode().append($createParagraphNode().append($createTextNode('A')), $createTextNode('B'))], '> AB']
  ])('keeps both texts when joining into a new %s', (type, $createQuotes, expected) => {
    const editor = createEditor({ nodes: [QuoteNode] })
    editor.update(() => $getRoot().append(...$createQuotes()), { discrete: true })

    const markdown = editor.getEditorState().read(() =>
      exportMarkdownFromLexical({
        root: $getRoot(),
        visitors: [
          LexicalRootVisitor,
          LexicalParagraphVisitor,
          LexicalTextVisitor,
          {
            ...LexicalQuoteVisitor,
            shouldJoin: (prev, next) => prev.type === type && next.type === type,
            join: (prev) => ({ ...prev })
          }
        ],
        toMarkdownExtensions: [],
        toMarkdownOptions: {},
        jsxComponentDescriptors: [],
        jsxIsAvailable: false
      })
    )

    expect(markdown.trim()).toBe(expected)
  })

  it('works with italics', () => {
    testIdenticalMarkdown(`*Hello* World`)
  })

  it('works with strong', () => {
    testIdenticalMarkdown(`**Hello** World`)
  })

  it('works with underline', () => {
    testIdenticalMarkdown(`<u>Hello</u> World`)
  })

  it('works with underline', () => {
    testIdenticalMarkdown(`a<u>***Hello***</u>a World`)
  })

  it.each(['***arp*:** Displays tables', '***a* b**', '***a `c`* b**', '~~a **b** c~~', '~~**a** b~~', '==**a** b==', '~~***a*** b~~'])(
    'keeps a format that runs past a nested one intact: %s',
    (markdown) => {
      testIdenticalMarkdown(markdown)
    }
  )

  it.each<[string, string, [number, number, TextFormatType][], string]>([
    ['highlight with a trailing space', 'make the word stand out', [[9, 14, 'highlight']], 'make the ==word== stand out'],
    ['highlight with a leading space', 'make the word stand out', [[8, 13, 'highlight']], 'make the ==word== stand out'],
    [
      'a bold space left after unbolding both words',
      '**hello world**',
      [
        [0, 5, 'bold'],
        [6, 11, 'bold']
      ],
      'hello world'
    ],
    ['an italic space inside bold', '**hello world**', [[5, 6, 'italic']], '**hello world**'],
    ['a paragraph that is only a bold space', '&#x20;', [[0, 1, 'bold']], '&#x20;'],
    [
      'a bold and italic space',
      'hello world',
      [
        [5, 6, 'bold'],
        [5, 6, 'italic']
      ],
      'hello world'
    ],
    [
      'bold and highlight with a trailing space',
      'a b c',
      [
        [2, 4, 'bold'],
        [2, 4, 'highlight']
      ],
      'a **==b==** c'
    ]
  ])('keeps whitespace outside of formatting markers: %s', (_, markdown, edits, expected) => {
    const { ref, editor, characters } = openEditor(markdown)
    for (const [from, to, format] of edits) {
      act(() => {
        editor.update(
          () => {
            const selection = $getRoot().getAllTextNodes()[0].select()
            const [anchor, offset] = $pointAt(from)
            selection.setTextNodeRange(anchor, offset, ...$pointAt(to))
            // The DOM selection sync does this in a browser. Without it, formatText cannot remove a format.
            selection.format = anchor.getFormat()
            selection.formatText(format)
          },
          { discrete: true, tag: 'skip-dom-selection' }
        )
      })
    }

    const saved = ref.current!.getMarkdown()
    expect(saved).toBe(expected)
    expect(openEditor(saved).characters()).toEqual(characters())
  })

  it('works with code', () => {
    testIdenticalMarkdown('`Hello` World')
  })
  it('works with code in strong', () => {
    testIdenticalMarkdown('**`Hello` World**')
  })

  it.each([
    ['**[a](https://x.com)**', '[**a**](https://x.com)'],
    ['~~[a](https://x.com)~~', '[~~a~~](https://x.com)'],
    ['<u>[a](https://x.com)</u>', '[<u>a</u>](https://x.com)'],
    ['**<kbd>a</kbd> b**', '<kbd>**a**</kbd> **b**'],
    ['**<span style="color: red">a</span> b**', '<span style="color: red">**a**</span> **b**'],
    ['<span style="color: red">**a** b</span>', '<span style="color: red">**a** b</span>']
  ])('keeps the surrounding formatting of text inside inline elements: %s', (markdown, expected) => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={markdown} plugins={[linkPlugin()]} />)
    expect(ref.current?.getMarkdown().trim()).toEqual(expected)
  })

  it('keeps formatting that a custom import visitor assigns to a child node', () => {
    const UnderlineLinksInEmphasisVisitor: MdastImportVisitor<Mdast.Emphasis> = {
      testNode: 'emphasis',
      visitNode({ mdastNode, actions, lexicalParent }) {
        actions.addFormatting(IS_ITALIC)
        mdastNode.children.forEach((child) => {
          if (child.type === 'link') {
            actions.addFormatting(IS_UNDERLINE, child)
          }
        })
        actions.visitChildren(mdastNode, lexicalParent)
      }
    }

    const editor = createEditor({
      namespace: 'test-editor',
      nodes: [ParagraphNode, TextNode, LinkNode],
      onError(error) {
        throw error
      }
    })

    let linkTextFormat = 0
    editor.update(() => {
      importMarkdownToLexical({
        root: $getRoot(),
        markdown: '*[a](https://x.com)*',
        visitors: [MdastRootVisitor, MdastParagraphVisitor, MdastTextVisitor, MdastLinkVisitor, UnderlineLinksInEmphasisVisitor],
        syntaxExtensions: [],
        mdastExtensions: [],
        jsxComponentDescriptors: [],
        directiveDescriptors: [],
        codeBlockEditorDescriptors: [],
        defaultCodeBlockLanguage: ''
      })
      linkTextFormat = $getRoot().getAllTextNodes()[0].getFormat()
    })

    expect(linkTextFormat).toBe(IS_UNDERLINE)
  })

  it('preserves fenced code block metadata when CodeMirror handles a configured language', () => {
    const ref = React.createRef<MDXEditorMethods>()
    const markdown = `
\`\`\`tsx live react
export default function App() {
  return <h1>Hello world</h1>
}
\`\`\`
`.trim()

    render(
      <MDXEditor
        ref={ref}
        markdown={markdown}
        plugins={[codeBlockPlugin(), codeMirrorPlugin({ codeBlockLanguages: { tsx: 'TypeScript (React)' } })]}
      />
    )

    expect(ref.current?.getMarkdown().trim()).toEqual(markdown)
  })

  it('falls back to the default code block language for unsupported languages with metadata', () => {
    const ref = React.createRef<MDXEditorMethods>()
    const onError = vi.fn()
    const markdown = `
Before fence.

\`\`\`unsupported live
some content
\`\`\`

After fence.
`.trim()

    render(
      <MDXEditor
        ref={ref}
        markdown={markdown}
        onError={onError}
        plugins={[codeBlockPlugin({ defaultCodeBlockLanguage: 'txt' }), codeMirrorPlugin({ codeBlockLanguages: { txt: 'Plain text' } })]}
      />
    )

    expect(onError).not.toHaveBeenCalled()
    const html = ref.current?.getContentEditableHTML() ?? ''
    expect(html).toContain('some content')
    expect(html).toContain('After fence.')
    expect(ref.current?.getMarkdown().trim()).toEqual(markdown)
  })

  it('imports valid and malformed code block JSON without leaking invalid custom fields', () => {
    const editor = createEditor({
      namespace: 'code-block-json-test',
      nodes: [CodeBlockNode],
      onError(error) {
        throw error
      }
    })

    editor.update(
      () => {
        const base = { type: 'codeblock', version: 1 }
        const serializedNodes = [
          CodeBlockNode.importJSON({
            ...base,
            code: 'const valid = true',
            language: 'ts',
            meta: 'live'
          }),
          CodeBlockNode.importJSON(base),
          CodeBlockNode.importJSON({ ...base, code: 42, language: null, meta: false })
        ]
        expect(serializedNodes.map((node) => node.exportJSON())).toEqual([
          { type: 'codeblock', version: 1, code: 'const valid = true', language: 'ts', meta: 'live' },
          { type: 'codeblock', version: 1, code: '', language: '', meta: '' },
          { type: 'codeblock', version: 1, code: '', language: '', meta: '' }
        ])
      },
      { discrete: true }
    )
  })

  it('round-trips thematic breaks through the retained React node path', () => {
    const ref = React.createRef<MDXEditorMethods>()
    render(<MDXEditor ref={ref} markdown={'Before\n\n***\n\nAfter'} plugins={[thematicBreakPlugin()]} />)

    expect(ref.current?.getMarkdown().trim()).toEqual('Before\n\n***\n\nAfter')
  })
})

const parseAndExportList = (markdown: string) => {
  const mdastVisitors = [
    MdastRootVisitor,
    MdastParagraphVisitor,
    MdastTextVisitor,
    MdastBreakVisitor,
    MdastListVisitor,
    MdastListItemVisitor,
    MdastCodeVisitor
  ]
  const lexicalVisitors = [
    LexicalRootVisitor,
    LexicalParagraphVisitor,
    LexicalTextVisitor,
    LexicalLinebreakVisitor,
    LexicalListVisitor,
    LexicalListItemVisitor,
    CodeBlockVisitor
  ]

  const editor = createEditor({
    namespace: 'test-editor',
    nodes: [ParagraphNode, TextNode, ListItemNode, ListNode, CodeBlockNode],
    onError(error) {
      throw error
    }
  })

  let exportedMarkdown = ''

  editor.update(() => {
    importMarkdownToLexical({
      root: $getRoot(),
      markdown,
      visitors: mdastVisitors,
      syntaxExtensions: [],
      mdastExtensions: [],
      jsxComponentDescriptors: [],
      directiveDescriptors: [],
      codeBlockEditorDescriptors: [{ match: () => true, priority: 0, Editor: () => null }],
      defaultCodeBlockLanguage: ''
    })

    exportedMarkdown = exportMarkdownFromLexical({
      root: $getRoot(),
      visitors: lexicalVisitors,
      toMarkdownExtensions: [],
      toMarkdownOptions: {},
      jsxComponentDescriptors: [],
      jsxIsAvailable: false
    }).trim()
  })

  return exportedMarkdown
}

describe('List parsing and serialization', () => {
  test('preserves both a hard break and a paragraph break in one list item', () => {
    const markdown = '* one\\\n  two\n\n  three'
    expect(parseAndExportList(markdown)).toBe(markdown)
  })

  test('preserves empty lines inside unordered lists', () => {
    const markdown = `* This is the first list item.
* Here's the second list item.

  I need to add another paragraph below the second list item.

  And another one.
* And here's the third list item.`

    const exportedMarkdown = parseAndExportList(markdown)
    expect(exportedMarkdown).toEqual(markdown)
  })

  test('preserves empty lines inside ordered lists', () => {
    const markdown = `1. This is the first list item.
2. Here's the second list item.

   I need to add another paragraph below the second list item.

   And another one.
3. And here's the third list item.`

    const exportedMarkdown = parseAndExportList(markdown)
    expect(exportedMarkdown).toEqual(markdown)
  })

  test('does not insert extra blank lines before paragraphs that follow list item code blocks', () => {
    const markdown = `* This is the first list item.
* Here's the second list item.
  \`\`\`txt
  code
  \`\`\`
  I need to add another paragraph below the code block.
* And here's the third list item.`

    const exportedMarkdown = parseAndExportList(markdown)
    expect(exportedMarkdown).toEqual(markdown)
  })
})

it.each([true, false])('accepts a foreign tree without reordering visitors (frozen %s)', (frozen) => {
  let visitors!: MarkdownParseOptions['visitors']
  render(
    <MDXEditor
      markdown=""
      plugins={[
        {
          postInit: (realm) => {
            visitors = [...realm.getValue(importVisitors$)]
          }
        }
      ]}
    />
  )
  const visitNode = vi.fn((context: Parameters<typeof MdastTextVisitor.visitNode>[0]) => {
    MdastTextVisitor.visitNode(context)
  })
  visitors.push({ ...MdastTextVisitor, priority: 100, visitNode })
  const last = visitors.at(-1)!
  if (frozen) Object.freeze(visitors)
  const tree: Mdast.Root = { type: 'root', children: [] }
  runInNewContext('tree.children = [{type:"paragraph",children:[{type:"text",value:"foreign"}]}]', { tree })
  expect(tree.children).not.toBeInstanceOf(Array)
  const editor = createEditor({
    onError: (error) => {
      throw error
    }
  })
  editor.update(
    () => {
      importMdastTreeToLexical({
        root: $getRoot(),
        visitors,
        mdastRoot: tree,
        directiveDescriptors: [],
        jsxComponentDescriptors: [],
        codeBlockEditorDescriptors: []
      })
      expect($getRoot().getTextContent()).toBe('foreign')
    },
    { discrete: true }
  )
  expect(visitNode).toHaveBeenCalledOnce()
  expect(visitors.at(-1)).toBe(last)
})

it('imports into an insertion point without requiring a Lexical element', () => {
  const editor = createEditor({
    onError: (error) => {
      throw error
    }
  })
  editor.update(
    () => {
      const collected: LexicalNode[] = []
      importMdastTreeToLexical({
        root: {
          getType: () => 'root',
          append: (node) => {
            collected.push(node)
          }
        },
        visitors: [MdastRootVisitor, MdastParagraphVisitor, MdastTextVisitor, MdastBreakVisitor],
        mdastRoot: {
          type: 'root',
          children: [{ type: 'paragraph', children: [{ type: 'text', value: 'one' }, { type: 'break' }, { type: 'text', value: 'two' }] }]
        },
        directiveDescriptors: [],
        jsxComponentDescriptors: [],
        codeBlockEditorDescriptors: []
      })
      expect(collected.map((node) => node.getTextContent())).toEqual(['one\ntwo'])
    },
    { discrete: true }
  )
})

it('respects a visitor that supplies its own children and disables traversal', () => {
  const editor = createEditor({
    onError: (error) => {
      throw error
    }
  })
  editor.update(
    () => {
      $getRoot().append($createParagraphNode().append($createTextNode('original')))
      const result = exportMarkdownFromLexical({
        root: $getRoot(),
        visitors: [
          LexicalRootVisitor,
          {
            ...LexicalParagraphVisitor,
            visitLexicalNode({ actions }) {
              actions.addAndStepInto('paragraph', { children: [{ type: 'text', value: 'replacement' }] }, false)
            }
          },
          LexicalTextVisitor
        ],
        toMarkdownExtensions: [],
        toMarkdownOptions: {},
        jsxComponentDescriptors: [],
        jsxIsAvailable: false
      })
      expect(result.trim()).toBe('replacement')
    },
    { discrete: true }
  )
})

it.each([
  [1, 'A'],
  [2, 'A'],
  [3, 'A😀']
] as const)('keeps whole Unicode characters when truncating to %i UTF-16 units', (limit, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="" plugins={[maxLengthPlugin(limit)]} />)
  const root = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    root.update(
      () => {
        $getRoot().selectEnd().insertText('A😀B')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
  if (limit === 2) {
    act(() => {
      root.update(
        () => {
          const selection = $getSelection()
          if (!$isRangeSelection(selection)) throw new Error('Expected caret')
          expect(selection.anchor.offset).toBe(1)
          expect(selection.isCollapsed()).toBe(true)
          selection.insertText('Z')
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
    expect(ref.current!.getMarkdown()).toBe('AZ')
  }
})

it('allows deleting one character at a time from over-limit content without losing more text', () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="abcdef" plugins={[maxLengthPlugin(3)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  const edit = (value: string) => {
    act(() => {
      editor.update(
        () => {
          const selection = $getRoot().selectEnd()
          if (value) selection.insertText(value)
          else {
            selection.anchor.offset--
            selection.removeText()
          }
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
    })
    return ref.current!.getMarkdown()
  }
  expect(edit('')).toBe('abcde')
  expect(edit('x')).toBe('abcde')
  expect(edit('')).toBe('abcd')
})

it('exports once and does not reimport Markdown on a rich-text edit with common plugins', () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={'> **quote**\n\n1. item\n\n[link](https://example.com?a=1&b=2)\n\nend'}
      plugins={[headingsPlugin(), listsPlugin(), quotePlugin(), linkPlugin(), maxLengthPlugin(1000)]}
    />
  )
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  using imports = vi.spyOn(markdownImport, 'importMarkdownToLexical')
  using exports = vi.spyOn(markdownExport, 'exportMarkdownFromLexical')
  act(() => {
    editor.update(
      () => {
        $getRoot().getAllTextNodes().at(-1)!.selectEnd().insertText('ing')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown().trim()).toMatch(/ending$/)
  expect(imports).not.toHaveBeenCalled()
  expect(exports).toHaveBeenCalledTimes(1)
})

it('limits text inserted in the same tick as setMarkdown', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="abc" plugins={[maxLengthPlugin(5)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  await act(async () => {
    ref.current!.setMarkdown('12345')
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].selectEnd().insertText('67890')
      },
      { tag: 'skip-dom-selection' }
    )
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe('12345')
})

it.each([
  ['wonderful', 'abwoncd'],
  ['e\u0301👩‍💻', 'abe\u0301cd'],
  ['👩‍💻', 'abXYcd']
])('keeps text around a selected IME replacement of %s', async (word, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="abXYc" plugins={[maxLengthPlugin(7)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    // History needs the initial selection before the first edit.
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].selectEnd().insertText('d')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(2, 4)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.update(
      () => {
        const text = $getRoot().getAllTextNodes()[0]
        $setCompositionKey(text.getKey())
        text.select(2, 4).insertText(word)
        text.select(3, 3)
      },
      { discrete: true, tag: [COMPOSITION_START_TAG, 'skip-dom-selection'] }
    )
    editor.update(
      () => {
        $setCompositionKey(null)
      },
      // Desktop WebKit can finish without a composition-end tag.
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
  await act(async () => {
    editor.dispatchCommand(UNDO_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe(expected === 'abXYcd' ? 'abXYc' : 'abXYcd')
})

it.each([
  ['wonderful', 'ab**wond**ef'],
  ['a🙂bc', 'ab**a🙂b**ef'],
  ['👩‍💻', 'ab**cd**ef']
])('limits %s when composition replaces an entire formatted node', (word, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="ab**cd**ef" plugins={[maxLengthPlugin(8)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[1].select(0, 2)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.update(
      () => {
        // Chromium can give the committed word a different key from the selected text.
        const replacement = $createTextNode(word).toggleFormat('bold')
        $getRoot().getAllTextNodes()[1].replace(replacement)
        $setCompositionKey(replacement.getKey())
        replacement.selectEnd()
      },
      { discrete: true, tag: [COMPOSITION_START_TAG, 'skip-dom-selection'] }
    )
    editor.update(
      () => {
        $setCompositionKey(null)
      },
      { discrete: true, tag: [COMPOSITION_END_TAG, 'skip-dom-selection'] }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
})

it.each([
  ['a🙂bc', 'ab**ca🙂**f'],
  ['👩‍💻', 'ab**cd**ef']
])('preserves both sides of a backward IME replacement across formatting with %s', (word, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="ab**cd**ef" plugins={[maxLengthPlugin(7)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    editor.update(
      () => {
        const [, bold, plain] = $getRoot().getAllTextNodes()
        plain.select().setTextNodeRange(plain, 1, bold, 1)
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    editor.update(
      () => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection)) throw new Error('Missing replacement range')
        $setCompositionKey(selection.focus.key)
        selection.insertText(word)
      },
      { discrete: true, tag: [COMPOSITION_START_TAG, 'skip-dom-selection'] }
    )
    editor.update(
      () => {
        $setCompositionKey(null)
      },
      { discrete: true, tag: [COMPOSITION_END_TAG, 'skip-dom-selection'] }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
})

it('keeps an external replacement when it interrupts composition', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="abc" plugins={[maxLengthPlugin(3)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    editor.update(
      () => {
        const text = $getRoot().getAllTextNodes()[0]
        $setCompositionKey(text.getKey())
        text.selectEnd().insertText('han')
      },
      { discrete: true, tag: [COMPOSITION_START_TAG, 'skip-dom-selection'] }
    )
  })
  await act(async () => {
    ref.current!.setMarkdown('replacement')
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe('replacement')
  act(() => {
    editor.update(
      () => {
        $getRoot().getAllTextNodes()[0].select(10, 11).removeText()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe('replacemen')
})

it('allows an IME replacement to shorten text that still exceeds the limit', () => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor ref={ref} markdown="abcdef" plugins={[maxLengthPlugin(3)]} />)
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    editor.update(
      () => {
        const text = $getRoot().getAllTextNodes()[0]
        $setCompositionKey(text.getKey())
        text.select(4, 6).insertText('한')
      },
      { discrete: true, tag: [COMPOSITION_START_TAG, 'skip-dom-selection'] }
    )
  })
  expect(ref.current!.getMarkdown()).toBe('abcdef')
  act(() => {
    editor.update(
      () => {
        $setCompositionKey(null)
      },
      { discrete: true, tag: [COMPOSITION_END_TAG, 'skip-dom-selection'] }
    )
  })
  expect(ref.current!.getMarkdown()).toBe('abcd한')
})

it('provides a real output root to a custom root visitor', () => {
  const ref = React.createRef<MDXEditorMethods>()
  render(
    <MDXEditor
      ref={ref}
      markdown="example"
      plugins={[
        {
          init(realm) {
            realm.pub(addExportVisitor$, {
              priority: 1000,
              testLexicalNode: $isRootNode,
              visitLexicalNode({ mdastParent, actions, lexicalNode }) {
                expect(mdastParent.type).toBe('root')
                actions.visitChildren(lexicalNode, mdastParent)
              }
            })
          }
        }
      ]}
    />
  )
  expect(ref.current!.getMarkdown()).toBe('example')
})

it('distinguishes insertion points from Lexical nodes in custom import visitors', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  const parents: string[] = []
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown="example"
      plugins={[
        {
          init(realm) {
            realm.pub(addImportVisitor$, {
              priority: 1000,
              testNode: 'paragraph',
              visitNode({ lexicalParent, actions }) {
                expectTypeOf(lexicalParent).toEqualTypeOf<LexicalNode | import('../importMarkdownToLexical').ImportPoint>()
                parents.push('getKey' in lexicalParent ? lexicalParent.getKey() : 'insertion')
                actions.nextVisitor()
              }
            })
          }
        }
      ]}
    />
  )
  const root = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  act(() => {
    root.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  await act(async () => {
    ref.current!.insertMarkdown('more')
    await Promise.resolve()
  })
  expect(parents).toEqual(['root', 'insertion'])
  expect(ref.current!.getMarkdown()).toContain('more')
})

it('exposes and preserves spread attributes on generic HTML nodes', () => {
  const ref = React.createRef<MDXEditorMethods>()
  const markdown = 'x <span {...props} title="label">text</span>'
  const { container } = render(<MDXEditor ref={ref} markdown={markdown} />)
  const root = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  root.read(() => {
    const paragraph = $getRoot().getFirstChild()
    if (!(paragraph instanceof ParagraphNode)) throw new Error('Expected paragraph')
    const html = paragraph.getLastChild()
    if (!$isGenericHTMLNode(html)) throw new Error('Expected HTML')
    const attributes = html.getAttributes()
    expectTypeOf(attributes).toEqualTypeOf<import('mdast-util-mdx-jsx').MdxJsxTextElement['attributes']>()
    expect(attributes.map((attr) => (attr.type === 'mdxJsxAttribute' ? attr.name : attr.value))).toEqual(['...props', 'title'])
  })
  expect(ref.current!.getMarkdown()).toBe(markdown)
})

it.each([
  ['cleared', [''], false, 'next'],
  ['cleared with whitespace', [' \n '], false, 'next'],
  ['cleared after blur', [''], true, 'next'],
  ['cleared and refilled', ['', '**first**'], false, '**nextfirst**']
] as const)('updates the format when the editor is %s', async (_, values, blur, expected) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container, getByLabelText } = render(
    <MDXEditor ref={ref} markdown="" plugins={[toolbarPlugin({ toolbarContents: () => <BoldItalicUnderlineToggles /> })]} />
  )
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]'))!
  act(() => {
    editor.getRootElement()!.focus()
    editor.update(
      () => {
        const selection = $getRoot().selectEnd()
        selection.toggleFormat('bold')
        selection.insertText('first')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe('**first**')
  const bold = getByLabelText('Remove bold')
  expect(bold).toHaveAttribute('data-state', 'on')

  await act(async () => {
    if (blur) editor.getRootElement()!.blur()
    for (const value of values) ref.current!.setMarkdown(value)
    await Promise.resolve()
  })
  if (blur) {
    expect(bold).toHaveAttribute('data-state', 'off')
    expect(editor.getRootElement()).not.toHaveFocus()
    await act(async () => {
      editor.focus()
      await Promise.resolve()
    })
  }
  act(() => {
    editor.update(
      () => {
        const selection = $getSelection()
        if (!$isRangeSelection(selection)) throw new Error('Expected caret')
        selection.insertText('next')
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  expect(ref.current!.getMarkdown()).toBe(expected)
})

describe('setMarkdown called again before the first call is applied', () => {
  it.each([
    ['cleared and refilled', ['', 'Original'], 'Original'],
    ['switched away and back', ['Other', 'Original'], 'Original'],
    ['repeated', ['Other', 'Other'], 'Other']
  ])('keeps the last value when %s', async (_, values, expected) => {
    const ref = React.createRef<MDXEditorMethods>()
    const onChange = vi.fn()
    render(<MDXEditor ref={ref} markdown="Original" onChange={onChange} />)
    await act(async () => {
      for (const value of values) ref.current!.setMarkdown(value)
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe(expected)
    expect(onChange).not.toHaveBeenCalled()

    await act(async () => {
      ref.current!.setMarkdown('Next')
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('Next')
  })
})

it('ignores a synchronous retry of rejected Markdown and accepts a subsequent recovery', async () => {
  const ref = React.createRef<MDXEditorMethods>()
  const onChange = vi.fn()
  const onError = vi.fn(({ source }: { source: string }) => {
    if (onError.mock.calls.length < 3) ref.current!.setMarkdown(source)
  })
  const { container } = render(<MDXEditor ref={ref} markdown="Original" onError={onError} onChange={onChange} />)
  await act(async () => {
    ref.current!.setMarkdown('<unfinished>')
    await Promise.resolve()
  })
  expect(onError).toHaveBeenCalledOnce()
  await act(async () => {
    ref.current!.setMarkdown('Recovered')
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe('Recovered')
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => {
    const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]'))!
    editor.update(() => {
      $getRoot().append($createParagraphNode().append($createTextNode('More')))
    })
    await Promise.resolve()
  })
  expect(onChange).toHaveBeenCalled()
})
