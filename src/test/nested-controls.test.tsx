import React from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { it, expect, vi, afterEach, onTestFinished } from 'vite-plus/test'
import { $getRoot, BLUR_COMMAND, UNDO_COMMAND, REDO_COMMAND, getNearestEditorFromDOMNode } from 'lexical'
import { Editing } from '../examples/nested-controls'
import {
  listsPlugin,
  AdmonitionDirectiveDescriptor,
  codeBlockPlugin,
  codeMirrorPlugin,
  ChangeAdmonitionType,
  ChangeCodeMirrorLanguage,
  MDXEditor,
  toolbarPlugin,
  jsxPlugin,
  type MDXEditorMethods,
  GenericJsxEditor,
  directivesPlugin,
  GenericDirectiveEditor
} from '../'

afterEach(() => vi.unstubAllGlobals())

it('allows toolbar controls to mount before a matching editor is focused', () => {
  const { container } = render(
    <MDXEditor
      markdown="plain"
      plugins={[
        toolbarPlugin({
          toolbarContents: () => (
            <>
              <ChangeAdmonitionType />
              <ChangeCodeMirrorLanguage />
            </>
          )
        })
      ]}
    />
  )
  expect(container.querySelector('[role=combobox]')).toBeNull()
})

it('closes the property editor when locked and discards unsubmitted values', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  render(<Editing />)
  const trigger = screen.getAllByRole('button', { name: /edit tag properties/i })[0]
  fireEvent.click(trigger)
  fireEvent.change(await screen.findByDisplayValue('before'), { target: { value: 'not saved' } })
  fireEvent.click(screen.getByText('Lock'))
  expect(trigger).toBeDisabled()
  expect(screen.queryByDisplayValue('not saved')).toBeNull()
  fireEvent.click(screen.getByText('Unlock'))
  fireEvent.click(trigger)
  expect(await screen.findByDisplayValue('before')).toBeInTheDocument()
})

it.each(['Delete', 'Backspace'])('only removes an empty expression with %s', async (key) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(<MDXEditor markdown="Hello {value} end" ref={ref} plugins={[jsxPlugin({ jsxComponentDescriptors: [] })]} />)
  const input = screen.getByDisplayValue('value')
  fireEvent.keyDown(input, { key })
  expect(ref.current!.getMarkdown()).toContain('{value}')
  await act(async () => {
    await Promise.resolve()
    fireEvent.change(input, { target: { value: '' } })
  })
  await act(async () => {
    await Promise.resolve()
    fireEvent.keyDown(input, { key })
  })
  expect(container.querySelector('input')).toBeNull()
})

it.each([':tag[first]', '<Tag>first</Tag>'])('keeps multiple inline paragraphs on blur and reimport for %s', async (content) => {
  const ref = React.createRef<MDXEditorMethods>()
  const component = (markdown: string) => (
    <MDXEditor
      markdown={markdown}
      ref={ref}
      plugins={[
        directivesPlugin({
          directiveDescriptors: [
            { name: 'tag', testNode: (node) => node.name === 'tag', attributes: [], hasChildren: true, Editor: GenericDirectiveEditor }
          ]
        }),
        jsxPlugin({ jsxComponentDescriptors: [{ name: 'Tag', kind: 'text', props: [], hasChildren: true, Editor: GenericJsxEditor }] })
      ]}
    />
  )
  const { unmount } = render(component('Before ' + content + ' after'))
  const nested = getNearestEditorFromDOMNode(screen.getByText('first'))!
  await act(async () => {
    await Promise.resolve()
    nested.update(
      () => {
        for (const text of ['second', 'third']) {
          $getRoot().selectEnd().insertParagraph()
          $getRoot().selectEnd().insertText(text)
        }
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
    nested.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: new EventTarget() }))
  })
  const saved = ref.current!.getMarkdown()
  expect(saved).toContain('first second third')
  unmount()
  render(component(saved))
  expect(screen.getByText('first second third')).toBeInTheDocument()
})

it.each([
  [':::note\ninner\n:::', 'Admonition type', 'Tip', '::::info\n:::tip\ninner\n:::\n::::'],
  ['```js\ninner\n```', 'Code block language', 'TypeScript', ':::info\n```ts\ninner\n```\n:::']
])('updates the correct owner when focusing %s inside a directive', async (inner, label, option, output) => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() })
  onTestFinished(() => {
    Reflect.deleteProperty(Range.prototype, 'getClientRects')
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  })
  HTMLElement.prototype.scrollIntoView = vi.fn()
  onTestFinished(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
  })
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={'::::info\n' + inner + '\n::::'}
      plugins={[
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
        codeBlockPlugin(),
        codeMirrorPlugin({ codeBlockLanguages: { js: 'JavaScript', ts: 'TypeScript' }, autoLoadLanguageSupport: false }),
        toolbarPlugin({
          toolbarContents: () => (
            <>
              <ChangeAdmonitionType />
              <ChangeCodeMirrorLanguage />
            </>
          )
        })
      ]}
    />
  )
  const code = container.querySelector<HTMLElement>('.cm-content')
  if (code) {
    fireEvent.focus(code)
  } else {
    const nested = getNearestEditorFromDOMNode(screen.getByText('inner'))!
    act(() => {
      nested.getRootElement()!.focus()
    })
  }
  const trigger = await screen.findByRole('combobox', { name: label })
  fireEvent.keyDown(trigger, { key: 'Enter' })
  fireEvent.keyDown(await screen.findByRole('option', { name: option }), { key: 'Enter' })
  await waitFor(() => {
    expect(ref.current!.getMarkdown()).toBe(output)
  })
})

it.each(['Backspace', 'button'])('commits task toggles and code block removal via %s to the enclosing directive', async (action) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={':::note\n* plain\n* [ ] task\n\n```js\n```\n:::'}
      plugins={[
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
        listsPlugin(),
        codeBlockPlugin(),
        codeMirrorPlugin({ codeBlockLanguages: { js: 'JavaScript' }, autoLoadLanguageSupport: false })
      ]}
    />
  )
  fireEvent.click(screen.getByRole('checkbox'))
  await waitFor(() => {
    expect(ref.current!.getMarkdown()).toContain('[x] task')
  })
  if (action === 'button') fireEvent.click(screen.getByTitle('Delete code block'))
  else fireEvent.keyDown(container.querySelector('.cm-content')!, { key: 'Backspace' })
  await waitFor(() => {
    expect(ref.current!.getMarkdown()).not.toContain('```')
  })
})

it.each(['<Box>\nhello\n</Box>', ':::note\nhello\n:::'])('keeps restored children after undo, blur and redo in %s', async (markdown) => {
  const ref = React.createRef<MDXEditorMethods>()
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        jsxPlugin({ jsxComponentDescriptors: [{ name: 'Box', kind: 'flow', props: [], hasChildren: true, Editor: GenericJsxEditor }] }),
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })
      ]}
    />
  )
  const root = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  const nested = getNearestEditorFromDOMNode(screen.getByText('hello'))!
  const blur = () => {
    nested.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
  }
  for (const letter of ['A', 'B']) {
    act(() => {
      nested.update(
        () => {
          $getRoot().selectEnd().insertText(letter)
        },
        { discrete: true, tag: 'skip-dom-selection' }
      )
      blur()
    })
  }
  expect(ref.current!.getMarkdown()).toContain('helloAB')
  const undo = () =>
    act(async () => {
      root.dispatchCommand(UNDO_COMMAND, undefined)
      await Promise.resolve()
    })
  await undo()
  expect(ref.current!.getMarkdown()).toContain('helloA\n')
  expect(nested.getRootElement()?.textContent).toBe('helloA')
  act(blur)
  expect(ref.current!.getMarkdown()).toContain('helloA\n')
  await act(async () => {
    root.dispatchCommand(REDO_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(nested.getRootElement()?.textContent).toBe('helloAB')
  act(blur)
  expect(ref.current!.getMarkdown()).toContain('helloAB')
})

it.each([
  ['old', ''],
  ['new', ''],
  ['', ''],
  ['new', ' title="earlier"'],
  ['', ' title="earlier"']
])('preserves untouched JSX attributes when saving title "%s" with prefix "%s"', async (title, prefix) => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  const ref = React.createRef<MDXEditorMethods>()
  const markdown = '<Box' + prefix + ' {...before} title="old" enabled extra="keep" value={count} {...after} />'
  render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        jsxPlugin({
          jsxComponentDescriptors: [
            {
              name: 'Box',
              kind: 'flow',
              props: [
                { name: 'title', type: 'string' },
                { name: 'enabled', type: 'string' },
                { name: 'value', type: 'string' }
              ],
              Editor: GenericJsxEditor
            }
          ]
        })
      ]}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Edit Box properties' }))
  fireEvent.change(await screen.findByDisplayValue('old'), { target: { value: title } })
  await act(async () => {
    fireEvent.click(screen.getByText('Save'))
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe(markdown.replace(prefix, '').replace(' title="old"', title ? ' title="' + title + '"' : ''))
})

it.each([':::note\nHello {value} end\n:::', '<Box>\nHello {value} end\n</Box>'])(
  'commits expression edits and removal inside %s',
  async (markdown) => {
    const ref = React.createRef<MDXEditorMethods>()
    render(
      <MDXEditor
        ref={ref}
        markdown={markdown}
        plugins={[
          jsxPlugin({ jsxComponentDescriptors: [{ name: 'Box', kind: 'flow', props: [], hasChildren: true, Editor: GenericJsxEditor }] }),
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })
        ]}
      />
    )
    const input = screen.getByDisplayValue('value')
    const before = ref.current!.getMarkdown()
    await act(async () => {
      input.focus()
      fireEvent.change(input, { target: { value: 'edited' } })
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe(before.replace('{value}', '{edited}'))
    await act(async () => {
      fireEvent.change(input, { target: { value: '' } })
      await Promise.resolve()
    })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Delete' })
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe(before.replace('{value}', ''))
  }
)

it('uses the restored JSX properties when editing another attribute after undo', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
  const ref = React.createRef<MDXEditorMethods>()
  const markdown = '<Box title="one" role="banner" />'
  const { container } = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        jsxPlugin({
          jsxComponentDescriptors: [
            {
              name: 'Box',
              kind: 'flow',
              props: [
                { name: 'title', type: 'string' },
                { name: 'role', type: 'string' }
              ],
              Editor: GenericJsxEditor
            }
          ]
        })
      ]}
    />
  )
  const root = getNearestEditorFromDOMNode(container.querySelector('[contenteditable=true]')!)!
  const trigger = screen.getByRole('button', { name: 'Edit Box properties' })
  const edit = async (old: string, value: string) => {
    fireEvent.click(trigger)
    fireEvent.change(await screen.findByDisplayValue(old), { target: { value } })
    await act(async () => {
      fireEvent.click(screen.getByText('Save'))
      await Promise.resolve()
    })
  }
  act(() => {
    root.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true, tag: 'skip-dom-selection' }
    )
  })
  await edit('one', 'two')
  expect(ref.current!.getMarkdown()).toBe(markdown.replace('one', 'two'))
  await act(async () => {
    root.dispatchCommand(UNDO_COMMAND, undefined)
    await Promise.resolve()
  })
  expect(ref.current!.getMarkdown()).toBe(markdown)
  await edit('banner', 'note')
  expect(ref.current!.getMarkdown()).toBe(markdown.replace('banner', 'note'))
})
