import { $getRoot, SELECTION_CHANGE_COMMAND } from 'lexical'
import { currentBlockType$, rootEditor$ } from '../plugins/core'
import { listsPlugin } from '../plugins/lists'
import { act, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { describe, expect, expectTypeOf, it } from 'vite-plus/test'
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

it('clears the toolbar block type when selection enters a list', () => {
  let selected = ''
  let selectList: () => void
  render(
    <MDXEditor
      markdown={'text\n\n* one'}
      plugins={[
        listsPlugin(),
        {
          postInit(realm) {
            realm.sub(currentBlockType$, (value) => {
              selected = value
            })
            const editor = realm.getValue(rootEditor$)!
            selectList = () => {
              editor.update(
                () => {
                  $getRoot().getChildren()[1].selectEnd()
                  editor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined)
                },
                { discrete: true, tag: 'skip-dom-selection' }
              )
            }
          }
        }
      ]}
    />
  )
  act(() => {
    selectList()
  })
  expect(selected).toBe('')
})

it('preserves the empty single-choice signal in the toolbar callback', () => {
  const choices: ('note' | '')[] = []
  render(
    <MDXEditor
      markdown=""
      plugins={[
        toolbarPlugin({
          toolbarContents: () => (
            <ButtonOrDropdownButton<'note'>
              title="Insert note"
              items={[{ value: 'note', label: 'Note' }]}
              onChoose={(value) => {
                expectTypeOf(value).toEqualTypeOf<'note' | ''>()
                choices.push(value)
              }}
            >
              note
            </ButtonOrDropdownButton>
          )
        })
      ]}
    />
  )
  fireEvent.click(screen.getByText('note'))
  expect(choices).toEqual([''])
})

it('keeps an open dialog usable across theme and overlay container changes', () => {
  const plugins = [
    toolbarPlugin({
      toolbarContents: () => (
        <DialogButton
          tooltipTitle="Open"
          dialogInputPlaceholder="Draft"
          submitButtonTitle="Save"
          onSubmit={() => undefined}
          buttonContent="open"
        />
      )
    })
  ]
  const host = render(<div data-testid="overlay" />).getByTestId('overlay')
  const view = (theme: string, overlayContainer?: HTMLElement) => (
    <MDXEditor markdown="" plugins={plugins} className={theme} overlayContainer={overlayContainer} />
  )
  const { rerender } = render(view('light'))
  fireEvent.click(screen.getByText('open'))
  fireEvent.change(screen.getByPlaceholderText('Draft'), { target: { value: 'keep' } })
  rerender(view('dark'))
  expect(screen.getByPlaceholderText('Draft')).toHaveValue('keep')
  expect(screen.getByRole('dialog').closest('.mdxeditor-popup-container')).toHaveClass('dark')
  rerender(view('dark', host))
  expect(host).toContainElement(screen.getByRole('dialog'))
  expect(screen.getByPlaceholderText('Draft')).toHaveValue('keep')
  fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
  expect(document.body.style.pointerEvents).not.toBe('none')
})
