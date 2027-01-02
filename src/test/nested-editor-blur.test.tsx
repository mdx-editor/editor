import * as markdownExport from '../exportMarkdownFromLexical'
import * as fc from 'fast-check'
import { propertyOptions, propertyTestOptions } from './property'
import { Realm } from '@mdxeditor/gurx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import {
  $getRoot,
  $isTextNode,
  BLUR_COMMAND,
  FOCUS_COMMAND,
  HISTORY_PUSH_TAG,
  UNDO_COMMAND,
  REDO_COMMAND,
  SELECTION_CHANGE_COMMAND,
  SKIP_DOM_SELECTION_TAG,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import type { ContainerDirective } from 'mdast-util-directive'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { GenericDirectiveEditor } from '../directive-editors/GenericDirectiveEditor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import {
  activeEditor$,
  editorInFocus$,
  historyState$,
  markdown$,
  toMarkdownOptions$,
  NESTED_EDITOR_UPDATED_COMMAND,
  rootEditor$
} from '../plugins/core'
import { $isDirectiveNode, type DirectiveDescriptor, directivesPlugin } from '../plugins/directives'
import { tablePlugin } from '../plugins/table'
import { toolbarPlugin } from '../plugins/toolbar'
import { KitchenSinkToolbar } from '../plugins/toolbar/components/KitchenSinkToolbar'

const insertDirectiveDescriptor: DirectiveDescriptor = {
  name: 'ins',
  type: 'textDirective',
  testNode: (node) => node.name === 'ins',
  attributes: [],
  hasChildren: true,
  Editor: GenericDirectiveEditor
}

function renderAdmonitionEditor(markdown: string, onChange?: React.ComponentProps<typeof MDXEditor>['onChange']) {
  let realm!: Realm
  const ref = React.createRef<MDXEditorMethods>()
  const rendered = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      onChange={onChange}
      plugins={[
        {
          postInit: (r) => {
            realm = r
          }
        },
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor, insertDirectiveDescriptor] }),
        tablePlugin(),
        toolbarPlugin({ toolbarContents: () => <KitchenSinkToolbar /> })
      ]}
    />
  )
  return { ...rendered, realm, ref }
}

function changeText(editor: LexicalEditor, value: string) {
  act(() => {
    editor.getRootElement()!.focus()
  })
  act(() => {
    editor.update(
      () => {
        const text = $getRoot().getFirstDescendant()
        if (!$isTextNode(text)) throw new Error('Expected note text')
        text.setTextContent(value)
      },
      { discrete: true, tag: [HISTORY_PUSH_TAG, SKIP_DOM_SELECTION_TAG] }
    )
  })
}

async function focusAdmonition(container: HTMLElement, editorCount = 2) {
  await waitFor(() => {
    expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(editorCount)
  })
  const [rootElement, nestedElement] = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')
  const nestedEditor = getNearestEditorFromDOMNode(nestedElement)!
  act(() => {
    nestedEditor.update(
      () => {
        $getRoot().selectEnd()
      },
      { discrete: true }
    )
    nestedEditor.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined)
  })
  return { rootElement, nestedEditor }
}

const insertAdmonitionButton = (container: HTMLElement) => container.querySelector('button[aria-label="Insert Admonition"]')

describe('nested editor focus state', () => {
  beforeAll(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn()
        unobserve = vi.fn()
        disconnect = vi.fn()
      }
    )
    // jsdom can't measure text, and Lexical measures the caret when an editor gets focus.
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() })
  })

  afterAll(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  })

  it.each([
    [':::note\nA\n:::', 1],
    ['| Header |\n| ------ |\n| A      |', 2]
  ] as const)('exports each nested edit once when the app echoes onChange for %s', (markdown, index) => {
    const onChange = vi.fn()
    const { container, ref } = renderAdmonitionEditor(markdown, onChange)
    const editor = getNearestEditorFromDOMNode(container.querySelectorAll('[contenteditable=true]')[index])!
    onChange.mockImplementation((value: string) => {
      ref.current!.setMarkdown(value)
    })
    using exports = vi.spyOn(markdownExport, 'exportMarkdownFromLexical')
    changeText(editor, 'AB')
    expect(ref.current!.getMarkdown()).toContain('AB')
    expect(exports).toHaveBeenCalledTimes(1)
    changeText(editor, 'ABC')
    expect(ref.current!.getMarkdown()).toContain('ABC')
    expect(exports).toHaveBeenCalledTimes(2)
  })

  it('uses the latest export options while a nested draft is active', async () => {
    const { container, realm, ref } = renderAdmonitionEditor(':::note\n**A**\n:::', vi.fn())
    const { nestedEditor } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    expect(ref.current!.getMarkdown()).toBe(':::note\n**AB**\n:::')
    act(() => {
      realm.pub(toMarkdownOptions$, { strong: '_' })
    })
    expect(ref.current!.getMarkdown()).toBe(':::note\n__AB__\n:::')
  })

  it('keeps drafts, saved content and notifications in sync across editing sessions', propertyTestOptions, async () => {
    const session = fc.record({
      edits: fc.integer({ min: 1, max: 3 }),
      undo: fc.integer({ min: 0, max: 3 }),
      redo: fc.boolean(),
      finish: fc.constantFrom('blur', 'discard', 'replace')
    })
    await fc.assert(
      fc.property(fc.boolean(), fc.array(session, { minLength: 1, maxLength: 4 }), async (table, sessions) => {
        const documentFor = (text: string) => (table ? `| header |\n| ------ |\n| ${text.padEnd(6)} |` : `:::note\n${text}\n:::`)
        let saved = 'A'
        let realm!: Realm
        const changes: string[] = []
        const ref = React.createRef<MDXEditorMethods>()
        const { container } = render(
          <MDXEditor
            ref={ref}
            markdown={documentFor(saved)}
            onChange={(value) => changes.push(value)}
            plugins={[
              {
                postInit(r) {
                  realm = r
                }
              },
              directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
              tablePlugin()
            ]}
          />
        )
        changes.length = 0
        const expected: string[] = []
        const editable = () => container.querySelectorAll<HTMLElement>('[contenteditable=true]')[table ? 2 : 1]
        function check(text: string) {
          expect(editable().textContent).toBe(text)
          expect(ref.current!.getMarkdown()).toBe(documentFor(text))
          expect(changes).toEqual(expected)
        }
        let next = 0
        /* oxlint-disable no-await-in-loop -- Each command depends on the state committed by the preceding command. */
        for (const { edits, undo, redo, finish } of sessions) {
          const editor = getNearestEditorFromDOMNode(editable())!
          act(() => {
            editable().focus()
          })
          act(() => {
            editor.update(
              () => {
                $getRoot().selectEnd()
              },
              { discrete: true }
            )
          })
          const versions = [saved]
          for (let i = 0; i < edits; i++) {
            const text = 'v' + ++next
            versions.push(text)
            changeText(editor, text)
            expected.push(documentFor(text))
            check(text)
          }
          let index = edits
          const steps = Math.min(undo, edits)
          for (let i = 0; i < (redo ? 2 * steps : steps); i++) {
            const undoing = i < steps
            await act(async () => {
              editor.dispatchCommand(undoing ? UNDO_COMMAND : REDO_COMMAND, undefined)
              await Promise.resolve()
            })
            index += undoing ? -1 : 1
            expected.push(documentFor(versions[index]))
            check(versions[index])
          }
          if (finish === 'blur') saved = versions[index]
          if (finish === 'replace') saved = 'r' + ++next
          await act(async () => {
            if (finish === 'blur') editable().blur()
            else ref.current!.setMarkdown(documentFor(saved))
            await Promise.resolve()
          })
          check(saved)
          expect(realm.getValue(markdown$)).toBe(documentFor(saved))
          if (finish === 'blur' && index > 0) {
            for (const [command, text] of [
              [UNDO_COMMAND, versions[0]],
              [REDO_COMMAND, saved]
            ] as const) {
              await act(async () => {
                realm.getValue(rootEditor$)!.dispatchCommand(command, undefined)
                await Promise.resolve()
              })
              expected.push(documentFor(text))
              check(text)
            }
          }
        }
        /* oxlint-enable no-await-in-loop */
      }),
      propertyOptions
    )
  })

  it('keeps the admonition toolbar when focus leaves the editor (#469)', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\nafter')
    const { nestedEditor } = await focusAdmonition(container)
    expect(insertAdmonitionButton(container)).toBeNull()

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: null }))
    })

    // Toolbar actions still target the admonition, so the toolbar must not offer InsertAdmonition.
    expect(realm.getValue(activeEditor$)).toBe(nestedEditor)
    expect(realm.getValue(editorInFocus$)?.editorRef).toBe(nestedEditor)
    expect(insertAdmonitionButton(container)).toBeNull()
  })

  it.each([
    ['an admonition', ':::note\nhello\n:::', 1],
    ['a table cell', '| hello |\n| ----- |\n| cell  |', 2]
  ] as const)('resets the toolbar when clearing after leaving %s', async (_, markdown, index) => {
    const { container, ref } = renderAdmonitionEditor(markdown)
    const send = render(<button>Send</button>).getByText('Send')
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(index + 1)
    })
    const element = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[index]
    const editor = getNearestEditorFromDOMNode(element)!
    act(() => {
      element.focus()
    })
    act(() => {
      editor.update(
        () => {
          const selection = $getRoot().selectEnd()
          selection.toggleFormat('bold')
          selection.insertText('first')
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
    })
    expect(screen.getByRole('button', { name: 'Bold', pressed: true })).toHaveAttribute('data-state', 'on')

    act(() => {
      send.focus()
    })
    await act(async () => {
      ref.current!.setMarkdown('')
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('')
    expect(screen.getByRole('button', { name: 'Bold', pressed: false })).toHaveAttribute('data-state', 'off')
    expect(send).toHaveFocus()
  })

  it.each([
    ['an admonition', ':::note\nhello\n:::', 1, ':::note\nhello world\n:::'],
    ['a table cell', '| hello |\n| ----- |\n| cell  |', 2, '| hello      |\n| ---------- |\n| cell world |'],
    [
      'a table cell in an admonition',
      ':::note\n| hello |\n| ----- |\n| cell  |\n:::',
      3,
      ':::note\n| hello      |\n| ---------- |\n| cell world |\n:::'
    ],
    [
      'a directive in a table cell',
      '| hello |\n| --- |\n| a :ins[cell] b |',
      3,
      '| hello                |\n| -------------------- |\n| a :ins[cell world] b |'
    ]
  ])('reports text typed in %s through getMarkdown and onChange before blur (#107)', async (_, markdown, index, expected) => {
    const onChange = vi.fn()
    const { container, ref } = renderAdmonitionEditor(markdown, onChange)
    onChange.mockClear()
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(index + 1)
    })
    const element = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[index]
    const editor = getNearestEditorFromDOMNode(element)!
    act(() => {
      element.focus()
    })
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
    })
    const rootEditor = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"]'))!
    const rootState = rootEditor.getEditorState()

    expect(ref.current!.getMarkdown()).toBe(expected)
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expected, false)
    // An app may pass the value it has just read back to the editor.
    act(() => {
      ref.current!.setMarkdown(ref.current!.getMarkdown())
    })
    // Saving here would add an Undo step in the middle of the user's typing.
    expect(rootEditor.getEditorState()).toBe(rootState)
    expect(document.activeElement).toBe(element)

    act(() => {
      editor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
    })
    expect(rootEditor.getEditorState()).not.toBe(rootState)
    expect(ref.current!.getMarkdown()).toBe(expected)
    expect(onChange).toHaveBeenCalledOnce()
  })

  it('saves a nested draft when a root command moves focus without removing the editor', async () => {
    const onChange = vi.fn()
    const { container, realm, ref } = renderAdmonitionEditor(':::note\nA\n:::', onChange)
    const outside = render(<button>Outside</button>).getByText('Outside')
    const { nestedEditor } = await focusAdmonition(container)
    onChange.mockClear()
    changeText(nestedEditor, 'AB')
    const root = realm.getValue(rootEditor$)!
    await act(async () => {
      root.update(
        () => {
          outside.focus()
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
      await Promise.resolve()
    })
    expect(outside).toHaveFocus()
    expect(realm.getValue(markdown$)).toBe(':::note\nAB\n:::')
    expect(ref.current!.getMarkdown()).toBe(':::note\nAB\n:::')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(':::note\nAB\n:::', false)
  })

  it('reports local Undo and Redo without committing the draft to the parent (#107)', async () => {
    const initial = ':::note\nA\n:::'
    const edited = ':::note\nAB\n:::'
    const onChange = vi.fn()
    const { container, realm, ref } = renderAdmonitionEditor(initial, onChange)
    const { nestedEditor } = await focusAdmonition(container)
    onChange.mockClear()
    changeText(nestedEditor, 'AB')
    expect(realm.getValue(markdown$)).toBe(initial)
    await act(async () => {
      nestedEditor.dispatchCommand(UNDO_COMMAND, undefined)
      await Promise.resolve()
    })
    await act(async () => {
      nestedEditor.dispatchCommand(REDO_COMMAND, undefined)
      await Promise.resolve()
    })
    expect(onChange.mock.calls).toEqual([
      [edited, false],
      [initial, false],
      [edited, false]
    ])
    await act(async () => {
      ref.current!.setMarkdown('replacement')
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe('replacement')
    expect(onChange).toHaveBeenCalledTimes(3)
  })

  it('returns the document unchanged from getMarkdown when a nested editor has focus but no edits', async () => {
    const markdown = ':::note\nline one\\\nline two\n:::'
    const { container, realm, ref } = renderAdmonitionEditor(markdown)
    const { nestedEditor } = await focusAdmonition(container)
    expect(realm.getValue(activeEditor$)).toBe(nestedEditor)
    expect(ref.current!.getMarkdown()).toBe(markdown)
  })

  it('keeps getMarkdown and onChange in sync when the parent updates a nested draft (#107)', async () => {
    const onChange = vi.fn()
    const { container, ref } = renderAdmonitionEditor(':::note\nhello\n:::', onChange)
    const { rootElement, nestedEditor } = await focusAdmonition(container)
    act(() => {
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
    })
    const setNode = (update: Partial<ContainerDirective>) => {
      getNearestEditorFromDOMNode(rootElement)!.update(
        () => {
          const node = $getRoot().getFirstChild()
          const mdastNode = $isDirectiveNode(node) && node.getMdastNode()
          if (mdastNode && mdastNode.type === 'containerDirective') node.setMdastNode({ ...mdastNode, ...update })
        },
        { discrete: true }
      )
      return ref.current!.getMarkdown()
    }
    const results: string[] = []
    onChange.mockClear()
    act(() => {
      results.push(setNode({ name: 'tip' }))
      results.push(setNode({ children: [{ type: 'paragraph', children: [{ type: 'text', value: 'new' }] }] }))
    })
    expect(results).toEqual([':::tip\nhello world\n:::', ':::tip\nnew\n:::'])
    expect(onChange.mock.calls).toEqual(results.map((value) => [value, false]))
  })

  it.each([
    ['an admonition', ':::note\nhello\n:::', 1],
    ['a table cell', '| hello |\n| --- |\n| cell |', 2]
  ])('saves the text typed in %s when focus leaves the toolbar for another place', async (_, markdown, index) => {
    const { container, realm } = renderAdmonitionEditor(markdown)
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(index + 1)
    })
    const element = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[index]
    const editor = getNearestEditorFromDOMNode(element)!
    act(() => {
      element.focus()
    })
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true, tag: SKIP_DOM_SELECTION_TAG }
      )
    })
    const activeCells = container.querySelectorAll('[data-active="true"]').length
    act(() => {
      container.querySelector<HTMLElement>('[data-toolbar-item]')!.focus()
    })
    // Toolbar actions still target the nested editor, and saving would add an Undo step before them.
    expect(realm.getValue(markdown$)).not.toContain(' world')
    expect(realm.getValue(activeEditor$)).toBe(editor)
    expect(container.querySelectorAll('[data-active="true"]')).toHaveLength(activeCells)
    act(() => {
      container.querySelector<HTMLElement>('[contenteditable="true"]')!.focus()
    })
    expect(realm.getValue(markdown$)).toContain(' world')
  })

  it('includes a deletion that returns a saved note to its initial text', async () => {
    const { container, ref } = renderAdmonitionEditor(':::note\nA\n:::')
    const { nestedEditor, rootElement } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    act(() => {
      rootElement.focus()
    })
    expect(ref.current!.getMarkdown()).toContain('AB')
    changeText(nestedEditor, 'A')
    expect(ref.current!.getMarkdown()).toBe(':::note\nA\n:::')
  })

  it('discards intermediate Undo steps when the user types and deletes before leaving', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nA\n:::')
    const { nestedEditor, rootElement } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    changeText(nestedEditor, 'A')
    act(() => {
      rootElement.focus()
    })
    expect(realm.getValue(historyState$).undoStack.some((entry) => entry.editor === nestedEditor)).toBe(false)
    expect(nestedEditor.getRootElement()?.textContent).toBe('A')
  })

  it('changes the document with every Undo after edits in a note and in a tip inside it', async () => {
    const { container, realm, ref } = renderAdmonitionEditor('::::note\nout\n\n:::tip\nin\n:::\n::::\n\nend')
    const { nestedEditor: note, rootElement } = await focusAdmonition(container, 3)
    const tip = getNearestEditorFromDOMNode(container.querySelectorAll('[contenteditable="true"]')[2])!
    const initial = ref.current!.getMarkdown()
    changeText(note, 'outX')
    act(() => {
      tip.getRootElement()!.focus()
    })
    // Moving the caret is what makes the tip the current history entry.
    act(() => {
      tip.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
    })
    const noteSaved = ref.current!.getMarkdown()
    expect(noteSaved).toBe(initial.replace('out', 'outX'))
    changeText(tip, 'inY')
    act(() => {
      rootElement.focus()
    })
    expect(ref.current!.getMarkdown()).toBe(noteSaved.replace('in\n', 'inY\n'))

    const undo = () =>
      act(async () => {
        realm.getValue(rootEditor$)!.dispatchCommand(UNDO_COMMAND, undefined)
        await Promise.resolve()
      })
    await undo()
    expect(ref.current!.getMarkdown()).toBe(noteSaved)
    await undo()
    expect(ref.current!.getMarkdown()).toBe(initial)
    expect(realm.getValue(historyState$).undoStack).toHaveLength(0)
  })

  it.each([
    ['an admonition', ':::note\nA\n:::', 1],
    ['a table cell', '| header |\n| ------ |\n| A      |', 2]
  ] as const)('lets the app discard a live draft in %s without another change event', async (_, markdown, index) => {
    const onChange = vi.fn()
    const { container, ref } = renderAdmonitionEditor(markdown, onChange)
    const editable = () => container.querySelectorAll<HTMLElement>('[contenteditable=true]')[index]
    await waitFor(() => {
      expect(editable()).toBeDefined()
    })
    const saved = ref.current!.getMarkdown()
    onChange.mockClear()
    changeText(getNearestEditorFromDOMNode(editable())!, 'AB')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('AB'), false)
    await act(async () => {
      ref.current!.setMarkdown(saved)
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe(saved)
    await waitFor(() => {
      expect(editable()).toHaveTextContent(/^A$/)
    })
    expect(onChange).toHaveBeenCalledOnce()
  })

  it('replaces a draft when the last of two pending replacements restores the saved Markdown', async () => {
    const saved = ':::note\nA\n:::'
    const onChange = vi.fn()
    const { container, ref } = renderAdmonitionEditor(saved, onChange)
    const { nestedEditor } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    await act(async () => {
      ref.current!.setMarkdown('Other')
      ref.current!.setMarkdown(saved)
      await Promise.resolve()
    })
    expect(ref.current!.getMarkdown()).toBe(saved)
    onChange.mockClear()
    const restored = await focusAdmonition(container)
    changeText(restored.nestedEditor, 'AB')
    expect(onChange).toHaveBeenCalledExactlyOnceWith(':::note\nAB\n:::', false)
  })

  it('preserves local Undo when a nested insertion finishes while typing', async () => {
    const { container, ref } = renderAdmonitionEditor(':::note\nA\n:::')
    const { nestedEditor } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    changeText(nestedEditor, 'ABC')
    act(() => {
      nestedEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
    })
    await act(async () => {
      nestedEditor.dispatchCommand(UNDO_COMMAND, undefined)
      await Promise.resolve()
    })
    expect(nestedEditor.getRootElement()?.textContent).toBe('AB')
    expect(ref.current!.getMarkdown()).toContain('AB\n')
  })

  it('stops listening for focus after unmounting with an external dialog open', async () => {
    const { container, realm, unmount } = renderAdmonitionEditor(':::note\nA\n:::')
    const { nestedEditor } = await focusAdmonition(container)
    const dialog = document.createElement('button')
    dialog.dataset.editorDialog = 'true'
    document.body.appendChild(dialog)
    onTestFinished(() => {
      dialog.remove()
    })
    changeText(nestedEditor, 'AB')
    act(() => {
      dialog.focus()
    })
    expect(realm.getValue(markdown$)).not.toContain('AB')
    unmount()
    const dispatch = vi.spyOn(nestedEditor, 'dispatchCommand')
    fireEvent.pointerDown(document.body)
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('saves when leaving for a different editor toolbar', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nA\n:::')
    const other = renderAdmonitionEditor('another')
    const { nestedEditor } = await focusAdmonition(container)
    changeText(nestedEditor, 'AB')
    act(() => {
      container.querySelector<HTMLElement>('[data-toolbar-item]')!.focus()
    })
    expect(realm.getValue(markdown$)).not.toContain('AB')
    act(() => {
      other.container.querySelector<HTMLElement>('[data-toolbar-item]')!.focus()
    })
    expect(realm.getValue(markdown$)).toContain('AB')
  })

  it('keeps saved edits when changing the admonition type after an outside blur', async () => {
    const { container, ref } = renderAdmonitionEditor(':::note\nhello\n:::')
    const { nestedEditor } = await focusAdmonition(container)
    act(() => {
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' world')
        },
        { discrete: true }
      )
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
    })
    expect(ref.current!.getMarkdown()).toContain('hello world')
    // Radix scrolls the active option into view, which jsdom does not implement.
    HTMLElement.prototype.scrollIntoView = vi.fn()
    onTestFinished(() => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    })
    const trigger = screen.getByRole('combobox', { name: 'Admonition type' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    fireEvent.keyDown(await screen.findByRole('option', { name: 'Tip' }), { key: 'Enter' })
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toContain(':::tip\nhello world\n:::')
    })
    expect(trigger).toHaveTextContent('Tip')
  })

  it('leaves the admonition toolbar when a table cell takes focus after an outside blur', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\n| A |\n| --- |\n| B |')
    const { nestedEditor } = await focusAdmonition(container, 4)
    const cell = container.querySelector<HTMLElement & { __lexicalEditor: LexicalEditor }>('td [contenteditable="true"]')!.__lexicalEditor
    await act(async () => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur'))
      cell.dispatchCommand(FOCUS_COMMAND, new FocusEvent('focus'))
      cell.dispatchCommand(SELECTION_CHANGE_COMMAND, undefined)
      await Promise.resolve()
    })
    expect(realm.getValue(activeEditor$)).toBe(cell)
    expect(insertAdmonitionButton(container)).not.toBeNull()
  })

  it('focuses the nested editor that has the caret only after a click in the node around it', async () => {
    const { container } = renderAdmonitionEditor('| hello |\n| --- |\n| cell |')
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(3)
    })
    const [root, , cell] = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')
    act(() => {
      root.focus()
    })
    document.getSelection()!.collapse(cell.querySelector('p')!, 0)
    // Pressing the resize handle of an image and releasing it elsewhere is a click on the root.
    fireEvent.click(root)
    expect(document.activeElement).toBe(root)
    fireEvent.click(cell.closest('td')!)
    expect(document.activeElement).toBe(cell)
  })

  it('clears the focus state when focus moves elsewhere inside the editor', async () => {
    const { container, realm } = renderAdmonitionEditor(':::note\nhello\n:::\n\nafter')
    const { rootElement, nestedEditor } = await focusAdmonition(container)

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: rootElement }))
    })

    expect(realm.getValue(editorInFocus$)).toBeNull()
  })

  it('clears the focus state when the focused nested editor unmounts', async () => {
    const { container, realm, ref } = renderAdmonitionEditor(':::note\nhello\n:::')
    await focusAdmonition(container)

    act(() => {
      ref.current!.setMarkdown('plain text')
    })
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(1)
    })

    expect(realm.getValue(editorInFocus$)).toBeNull()
    expect(realm.getValue(activeEditor$)).toBe(realm.getValue(rootEditor$))
    expect(insertAdmonitionButton(container)).not.toBeNull()
  })
})
