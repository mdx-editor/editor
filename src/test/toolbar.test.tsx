import { fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { MDXEditor } from '../MDXEditor'
import { InsertImage } from '../plugins/toolbar/components/InsertImage'
import { DialogButton } from '../plugins/toolbar/primitives/DialogButton'
import { ButtonOrDropdownButton, ButtonWithTooltip, SingleToggleGroup, ToolbarToggleItem } from '../plugins/toolbar/primitives/toolbar'
import { toolbarPlugin } from '../plugins/toolbar'
import { BlockTypeSelect } from '../plugins/toolbar/components/BlockTypeSelect'
import { headingsPlugin } from '../plugins/headings'
import { quotePlugin } from '../plugins/quote'

describe('toolbar accessibility', () => {
  it('defaults the single toggle group to single selection', () => {
    render(
      <MDXEditor
        markdown=""
        plugins={[
          toolbarPlugin({
            toolbarContents: () => (
              <SingleToggleGroup defaultValue="one">
                <ToolbarToggleItem value="one">One</ToolbarToggleItem>
                <ToolbarToggleItem value="two">Two</ToolbarToggleItem>
              </SingleToggleGroup>
            )
          })
        ]}
      />
    )
    const first = screen.getByText('One')
    const second = screen.getByText('Two')
    expect(first).toHaveAttribute('data-state', 'on')
    fireEvent.click(second)
    expect(first).toHaveAttribute('data-state', 'off')
    expect(second).toHaveAttribute('data-state', 'on')
  })

  it('exposes accessible names for icon-only toolbar controls', () => {
    render(
      <MDXEditor
        markdown=""
        plugins={[
          toolbarPlugin({
            toolbarContents: () => (
              <>
                <ButtonWithTooltip title="Insert code block">code</ButtonWithTooltip>
                <ButtonOrDropdownButton
                  title="Insert admonition"
                  onChoose={() => undefined}
                  items={[
                    { value: 'note', label: 'Note' },
                    { value: 'tip', label: 'Tip' }
                  ]}
                >
                  admonition
                </ButtonOrDropdownButton>
                <DialogButton
                  tooltipTitle="Insert YouTube video"
                  dialogInputPlaceholder="Paste URL"
                  submitButtonTitle="Insert video"
                  onSubmit={() => undefined}
                  buttonContent="video"
                />
                <InsertImage />
              </>
            )
          })
        ]}
      />
    )

    expect(screen.getByRole('button', { name: 'Insert code block' })).toBeInTheDocument()
    expect(screen.getByLabelText('Insert admonition')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Insert YouTube video' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Insert image' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Insert YouTube video' }))

    expect(screen.getByRole('button', { name: 'Close dialog' })).toBeInTheDocument()
  })
})

describe('block type selector', () => {
  it.each([
    { name: 'no block plugins', plugins: [], visible: false },
    { name: 'quotes alone', plugins: [quotePlugin()], visible: true },
    { name: 'headings alone', plugins: [headingsPlugin({ allowedHeadingLevels: [2, 4] })], visible: true },
    { name: 'quotes and headings', plugins: [quotePlugin(), headingsPlugin()], visible: true }
  ])('renders with $name', ({ plugins, visible }) => {
    render(<MDXEditor markdown="" plugins={[...plugins, toolbarPlugin({ toolbarContents: () => <BlockTypeSelect /> })]} />)
    expect(Boolean(screen.queryByRole('combobox', { name: 'Block type' }))).toBe(visible)
  })
})
