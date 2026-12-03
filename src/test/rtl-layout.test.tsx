import { render, waitFor } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vitest'
import { MDXEditor } from '../MDXEditor'
import { tablePlugin, toolbarPlugin, UndoRedo } from '../'

// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const tableMarkdown = `| Start | Left | Right |
| --- | :--- | ---: |
| a | b | c |
`

describe('editor direction', () => {
  it('gives the toolbar and portaled popups the direction of the host element', async () => {
    const { container } = render(
      <div dir="rtl">
        <MDXEditor markdown="" plugins={[toolbarPlugin({ toolbarContents: () => <UndoRedo /> })]} />
      </div>
    )
    await waitFor(() => {
      expect(container.querySelector('.mdxeditor-toolbar')).not.toBeNull()
    })
    expect(container.querySelector('.mdxeditor-toolbar')?.getAttribute('dir')).toBe('rtl')
    expect(document.querySelector('.mdxeditor-popup-container')?.getAttribute('dir')).toBe('rtl')
  })

  it('keeps left-to-right when the host has no rtl direction', async () => {
    const { container } = render(
      <div dir="ltr">
        <MDXEditor markdown="" plugins={[toolbarPlugin({ toolbarContents: () => <UndoRedo /> })]} />
      </div>
    )
    await waitFor(() => {
      expect(container.querySelector('.mdxeditor-toolbar')).not.toBeNull()
    })
    expect(container.querySelector('.mdxeditor-toolbar')?.getAttribute('dir')).toBe('ltr')
    expect(document.querySelector('.mdxeditor-popup-container')?.getAttribute('dir')).toBe('ltr')
  })

  it('aligns only columns with an explicit marker physically', async () => {
    const { container } = render(
      <div dir="rtl">
        <MDXEditor markdown={tableMarkdown} plugins={[tablePlugin()]} />
      </div>
    )
    await waitFor(() => {
      expect(container.querySelectorAll('th').length).toBeGreaterThan(0)
    })
    const headerCell = (text: string) => [...container.querySelectorAll('th')].find((cell) => cell.textContent === text)
    expect(headerCell('Start')?.className).toMatch(/startAlignedCell/)
    expect(headerCell('Left')?.className).toMatch(/leftAlignedCell/)
    expect(headerCell('Right')?.className).toMatch(/rightAlignedCell/)
  })
})
