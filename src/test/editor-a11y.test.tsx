import { Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { render, screen, waitFor } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vitest'
import { GenericJsxEditor, JsxComponentDescriptor, MDXEditor, jsxPlugin } from '../'
import { codeBlockPlugin } from '../plugins/codeblock'
import { codeMirrorPlugin } from '../plugins/codemirror'
import { tablePlugin } from '../plugins/table'

// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const jsxComponentDescriptors: JsxComponentDescriptor[] = [
  {
    name: 'Callout',
    kind: 'flow',
    hasChildren: true,
    props: [{ name: 'title', type: 'string' }],
    Editor: GenericJsxEditor
  }
]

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
