import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { GenericJsxEditor, JsxComponentDescriptor, MDXEditor, diffSourcePlugin, jsxPlugin } from '../'
import { codeBlockPlugin } from '../plugins/codeblock'
import { codeMirrorPlugin } from '../plugins/codemirror'
import { tablePlugin } from '../plugins/table'

const jsxComponentDescriptors: JsxComponentDescriptor[] = [
  {
    name: 'Callout',
    kind: 'flow',
    hasChildren: true,
    props: [{ name: 'title', type: 'string' }],
    Editor: GenericJsxEditor
  }
]

describe('source and diff editor accessibility', () => {
  it('names the source textbox', () => {
    render(<MDXEditor markdown="Draft" plugins={[diffSourcePlugin({ viewMode: 'source' })]} />)

    expect(screen.getByRole('textbox', { name: 'Markdown source' })).toHaveTextContent('Draft')
  })

  it('distinguishes the original from the current Markdown even when both are read-only', () => {
    render(<MDXEditor markdown="Draft" plugins={[diffSourcePlugin({ viewMode: 'diff', diffMarkdown: 'Original', readOnlyDiff: true })]} />)

    expect(screen.getByRole('textbox', { name: 'Original Markdown' })).toHaveTextContent('Original')
    expect(screen.getByRole('textbox', { name: 'Markdown source' })).toHaveTextContent('Draft')
  })

  it('lets applications translate each side of a diff separately', () => {
    render(
      <MDXEditor markdown="Draft" translation={(key) => key} plugins={[diffSourcePlugin({ viewMode: 'diff', diffMarkdown: 'Original' })]} />
    )

    expect(screen.getByRole('textbox', { name: 'contentArea.original' })).toHaveTextContent('Original')
    expect(screen.getByRole('textbox', { name: 'contentArea.source' })).toHaveTextContent('Draft')
  })

  it.each(['source', 'diff'] as const)('preserves custom CodeMirror labels in %s mode', (viewMode) => {
    const label = Prec.low(EditorView.contentAttributes.of({ 'aria-label': 'Post' }))
    render(<MDXEditor markdown="Draft" plugins={[diffSourcePlugin({ viewMode, codeMirrorExtensions: [label] })]} />)

    expect(screen.getAllByRole('textbox', { name: 'Post' })).toHaveLength(viewMode === 'diff' ? 2 : 1)
  })
})

describe('nested editor accessibility', () => {
  it('names the table add column and add row buttons and the cell editors', async () => {
    render(<MDXEditor markdown={'| A | B |\n| --- | --- |\n| 1 | 2 |\n'} plugins={[tablePlugin()]} />)

    expect(await screen.findByRole('button', { name: 'Add a column' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add a row' })).toBeInTheDocument()
    expect(screen.getAllByRole('textbox', { name: 'Table cell' })).toHaveLength(4)
  })

  it('names the JSX properties button and the nested editor', async () => {
    render(
      <MDXEditor
        markdown={'<Callout title="Note">\nText inside a component.\n</Callout>\n'}
        plugins={[jsxPlugin({ jsxComponentDescriptors })]}
      />
    )

    expect(await screen.findByRole('button', { name: 'Edit Callout properties' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Component content' })).toBeInTheDocument()
  })

  it.each(['extensions', 'language support'])('preserves the CodeMirror label from %s', (source) => {
    const label = EditorView.contentAttributes.of({ 'aria-label': 'Shell commands' })
    const plugin = codeMirrorPlugin({
      codeBlockLanguages: [{ name: 'Shell', alias: ['sh'], support: { extension: source === 'language support' ? label : [] } }],
      codeMirrorExtensions: source === 'extensions' ? [Prec.low(label)] : []
    })
    render(<MDXEditor markdown={'```sh\necho hi\n```\n'} plugins={[codeBlockPlugin(), plugin]} />)

    expect(screen.getByRole('textbox', { name: 'Shell commands' })).toBeInTheDocument()
  })

  it('names the CodeMirror content element', async () => {
    render(
      <MDXEditor
        markdown={'```sh\necho hi\n```\n'}
        plugins={[codeBlockPlugin(), codeMirrorPlugin({ codeBlockLanguages: { sh: 'Shell' } })]}
      />
    )

    await waitFor(() => {
      expect(document.querySelector('.cm-content')).toHaveAttribute('aria-label', 'Code block')
    })
  })
})
