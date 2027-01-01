import { $createParagraphNode, $createTextNode, $getRoot, getNearestEditorFromDOMNode, SKIP_DOM_SELECTION_TAG } from 'lexical'
import { act, render } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import {
  AdmonitionDirectiveDescriptor,
  directivesPlugin,
  jsxPlugin,
  listsPlugin,
  MDXEditor,
  type MDXEditorMethods,
  quotePlugin,
  type RealmPlugin
} from '../'

const plugins = () => [
  jsxPlugin(),
  listsPlugin(),
  quotePlugin(),
  directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })
]

function mount(markdown: string, editorPlugins: RealmPlugin[] = plugins()) {
  const ref = React.createRef<MDXEditorMethods>()
  const errors: string[] = []
  const { container } = render(
    <MDXEditor ref={ref} markdown={markdown} plugins={editorPlugins} onError={({ error }) => errors.push(error)} />
  )
  const editor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]'))!
  const text = () => editor.getEditorState().read(() => $getRoot().getTextContent())
  return { ref, errors, editor, text }
}

function typeParagraph(text: string, editorPlugins?: RealmPlugin[], boldText?: string) {
  const { ref, editor } = mount('placeholder', editorPlugins)
  act(() => {
    editor.update(
      () => {
        const paragraph = $createParagraphNode().append($createTextNode(text))
        if (boldText) paragraph.append($createTextNode(boldText).toggleFormat('bold'))
        $getRoot().clear().append(paragraph)
      },
      { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
    )
  })
  return ref.current!.getMarkdown()
}

describe('text that looks like an MDX import or export', () => {
  it.each(['import your contacts first', 'export the report as PDF', 'import x from "y"'])(
    'can be opened again after typing %s',
    (text) => {
      const saved = mount(typeParagraph(text))

      expect(saved.errors).toEqual([])
      expect(saved.text()).toBe(text)
    }
  )

  it.each(['import&#x20;your contacts', ':::note\nimport&#x20;your contacts\n:::'])('keeps %s on a round trip', (markdown) => {
    const { ref, errors } = mount(markdown)

    expect(errors).toEqual([])
    expect(ref.current!.getMarkdown()).toBe(markdown)
  })

  it.each(['* import your contacts', '> import your contacts', 'imports and exports', 'first line\nimport your contacts'])(
    'does not escape %s',
    (markdown) => {
      expect(mount(markdown).ref.current!.getMarkdown()).toBe(markdown)
    }
  )

  it('can be opened again when the bold text after the word starts with the space', () => {
    const markdown = typeParagraph('import', undefined, ' your contacts')
    const saved = mount(markdown)

    expect(markdown).toBe('import&#x20;**your contacts**')
    expect(saved.errors).toEqual([])
    expect(saved.text()).toBe('import your contacts')
  })

  it('does not escape without the JSX plugin', () => {
    expect(typeParagraph('import your contacts', [])).toBe('import your contacts')
  })
})
