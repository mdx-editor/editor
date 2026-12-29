import { act, render } from '@testing-library/react'
import {
  $getRoot,
  $isElementNode,
  $isTextNode,
  FORMAT_TEXT_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  getNearestEditorFromDOMNode,
  type TextFormatType,
  type TextNode
} from 'lexical'
import type { PhrasingContent } from 'mdast'
import { directiveToMarkdown } from 'mdast-util-directive'
import { toMarkdown } from 'mdast-util-to-markdown'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { GenericDirectiveEditor } from '../directive-editors/GenericDirectiveEditor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { $isDirectiveNode, type DirectiveDescriptor, directivesPlugin } from '../plugins/directives'
import { closeTextDirectives } from '../plugins/directives/textDirectiveToMarkdown'
import { linkPlugin } from '../plugins/link'

beforeAll(() => {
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

const textDirectiveDescriptor: DirectiveDescriptor = {
  name: 'any',
  type: 'textDirective',
  testNode: () => true,
  attributes: [],
  hasChildren: false,
  Editor: GenericDirectiveEditor
}

function setup(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  const onError = vi.fn()
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      onError={onError}
      plugins={[directivesPlugin({ directiveDescriptors: [textDirectiveDescriptor] }), linkPlugin()]}
    />
  )
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]'))!
  return { ref, onError, editor }
}

function editText({ editor }: ReturnType<typeof setup>, search: string, edit: (node: TextNode) => void) {
  act(() => {
    editor.update(
      () => {
        const paragraph = $getRoot().getFirstChild()
        const node = $isElementNode(paragraph) ? paragraph.getChildren().find((child) => child.getTextContent().includes(search)) : null
        if (!$isTextNode(node)) throw new Error(`Expected a text node with "${search}"`)
        edit(node)
      },
      { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
    )
  })
}

function expectReload(markdown: string, text: string) {
  const { ref, onError, editor } = setup(markdown)
  expect(onError).not.toHaveBeenCalled()
  expect(ref.current!.getMarkdown()).toBe(markdown)
  editor.getEditorState().read(() => {
    const paragraph = $getRoot().getFirstChild()
    const children = $isElementNode(paragraph) ? paragraph.getChildren() : []
    expect(children.filter($isDirectiveNode).map((node) => node.getMdastNode().name)).toEqual(['foo'])
    expect($getRoot().getTextContent()).toContain(text)
  })
}

describe('text directives followed directly by text or formatting', () => {
  it.each<[TextFormatType, string]>([
    ['bold', ':foo{}**.pdf** now'],
    ['italic', ':foo{}*.pdf* now'],
    ['strikethrough', ':foo{}~~.pdf~~ now']
  ])('stays intact when the text after it becomes %s', (format, expected) => {
    const rendered = setup(':foo.pdf now')
    editText(rendered, '.pdf', (node) => {
      node.select(0, 4)
      rendered.editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)
    })
    expect(rendered.ref.current!.getMarkdown()).toBe(expected)
    expectReload(expected, '.pdf')
  })

  it.each(['bar', '1', '-', ': ', '{x}'])('stays intact when "%s" is typed right after it', (typed) => {
    const rendered = setup(':foo now')
    editText(rendered, 'now', (node) => {
      node.select(0, 0).insertText(typed)
    })
    const expected = `:foo{}${typed} now`
    expect(rendered.ref.current!.getMarkdown()).toBe(expected)
    expectReload(expected, `${typed} now`)
  })

  it.each([
    ':foo now',
    ':foo.',
    ':foo**bar** now',
    ':foo{x now',
    ':fooя now',
    ':foo[x]**.pdf** now',
    ':foo{a="b"}**.pdf** now',
    '[a :foo](https://example.com) now',
    ':foo{}:bar now',
    ':foo\\:c now',
    ':foo&#x62;**.x** now'
  ])('saves %s unchanged', (markdown) => {
    const { ref, onError } = setup(markdown)
    expect(onError).not.toHaveBeenCalled()
    expect(ref.current!.getMarkdown()).toBe(markdown)
  })

  it('writes nested directives without repeating the work at every level', () => {
    let visits = 0
    let children: PhrasingContent[] = [{ type: 'text', value: '.x' }]
    for (let depth = 0; depth < 10; depth++) {
      children = [
        { type: 'textDirective', name: 'foo', attributes: {}, children: [] },
        { type: depth % 2 ? 'strong' : 'emphasis', children }
      ]
    }
    const original = directiveToMarkdown()
    const write = original.handlers!.textDirective!
    const extension = closeTextDirectives({
      ...original,
      handlers: {
        ...original.handlers,
        textDirective: (...args) => {
          visits++
          return write(...args)
        }
      }
    })
    const markdown = toMarkdown({ type: 'root', children: [{ type: 'paragraph', children }] }, { extensions: [extension] })
    expect(markdown.match(/:foo/g)).toHaveLength(10)
    // One visit to write each directive, and one for each directive around it.
    expect(visits).toBeLessThanOrEqual(55)
  })
})
