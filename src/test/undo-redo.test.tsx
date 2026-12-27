import { getPeerDependencyFromEditor } from '@lexical/extension'
import { HistoryExtension } from '@lexical/history'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Realm } from '@mdxeditor/gurx'
import {
  $createParagraphNode,
  $createTextNode,
  $getRoot,
  $isParagraphNode,
  BLUR_COMMAND,
  HISTORY_PUSH_TAG,
  REDO_COMMAND,
  UNDO_COMMAND,
  getNearestEditorFromDOMNode,
  type LexicalEditor
} from 'lexical'
import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { GenericJsxEditor } from '../jsx-editors/GenericJsxEditor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { codeBlockPlugin } from '../plugins/codeblock'
import { $createCodeBlockNode } from '../plugins/codeblock/CodeBlockNode'
import { activeEditor$, editorInFocus$, NESTED_EDITOR_UPDATED_COMMAND, rootEditor$ } from '../plugins/core'
import { createExtensionEditor } from '../plugins/core/lexicalExtensions'
import { directivesPlugin } from '../plugins/directives'
import { jsxPlugin } from '../plugins/jsx'
import { toolbarPlugin } from '../plugins/toolbar'
import { UndoRedo } from '../plugins/toolbar/components/UndoRedo'
import { ConditionalContents } from '../plugins/toolbar/primitives/toolbar'

function renderConditionalToolbar(suppressSharedHistory = false) {
  let realm!: Realm
  let editor!: LexicalEditor
  const ref = React.createRef<MDXEditorMethods>()
  render(
    <MDXEditor
      ref={ref}
      markdown="Initial"
      suppressSharedHistory={suppressSharedHistory}
      plugins={[
        {
          postInit: (r) => {
            realm = r
            editor = r.getValue(rootEditor$)!
          }
        },
        toolbarPlugin({
          toolbarContents: () => (
            <ConditionalContents
              options={[
                { when: (focused) => focused?.editorType === 'codeblock', contents: () => <span>Code toolbar</span> },
                { fallback: () => <UndoRedo /> }
              ]}
            />
          )
        })
      ]}
    />
  )
  const remount = () => {
    const rootNode = editor.getEditorState().read(() => $getRoot())
    act(() => {
      realm.pub(editorInFocus$, { editorType: 'codeblock', rootNode, editorRef: null })
    })
    expect(screen.queryByRole('radio', { name: /Undo/ })).not.toBeInTheDocument()
    act(() => {
      realm.pub(editorInFocus$, { editorType: 'lexical', rootNode, editorRef: editor })
    })
  }
  const edit = () => {
    act(() => {
      editor.update(
        () => {
          $getRoot().getFirstChildOrThrow().selectEnd()
        },
        { discrete: true }
      )
      editor.update(
        () => {
          const paragraph = $getRoot().getFirstChildOrThrow()
          if (!$isParagraphNode(paragraph)) {
            throw new Error('Expected the initial document to contain a paragraph')
          }
          paragraph.append($createTextNode(' edit'))
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })
  }
  return { realm, editor, ref, remount, edit }
}

const undo = () => screen.getByRole('radio', { name: /Undo/ })
const redo = () => screen.getByRole('radio', { name: /Redo/ })

describe('UndoRedo lifecycle', () => {
  it('restores undo and redo availability when conditional toolbar contents remount', async () => {
    const { ref, remount, edit } = renderConditionalToolbar()
    expect(undo()).toBeDisabled()
    expect(redo()).toBeDisabled()
    edit()
    await waitFor(() => {
      expect(undo()).toBeEnabled()
    })

    remount()
    expect(undo()).toBeEnabled()
    expect(redo()).toBeDisabled()
    fireEvent.click(undo())
    await waitFor(() => {
      expect(ref.current?.getMarkdown()).toBe('Initial')
    })
    remount()
    expect(undo()).toBeDisabled()
    expect(redo()).toBeEnabled()
    fireEvent.click(redo())
    await waitFor(() => {
      expect(ref.current?.getMarkdown()).toBe('Initial edit')
    })
  })

  it.each([false, true])('keeps an unchanged document disabled after remount (history suppressed: %s)', (suppressed) => {
    const { remount } = renderConditionalToolbar(suppressed)
    remount()
    expect(undo()).toBeDisabled()
    expect(redo()).toBeDisabled()
  })

  it('reads the active editor history instead of retaining another editor availability', () => {
    const { realm, editor, edit } = renderConditionalToolbar()
    edit()
    expect(undo()).toBeEnabled()
    const local = createExtensionEditor({ name: 'undo-redo-local', namespace: 'undo-redo-local', nodes: [], historyMode: 'table-local' })
    const noHistory = createExtensionEditor({ name: 'undo-redo-none', namespace: 'undo-redo-none', nodes: [], historyMode: 'none' })
    try {
      for (const activeEditor of [local, noHistory, null]) {
        act(() => {
          realm.pub(activeEditor$, activeEditor)
        })
        expect(undo()).toBeDisabled()
        expect(redo()).toBeDisabled()
      }
      act(() => {
        realm.pub(activeEditor$, editor)
      })
      expect(undo()).toBeEnabled()
      expect(redo()).toBeDisabled()
    } finally {
      local.dispose()
      noHistory.dispose()
    }
  })
})

describe('block at the end of the document', () => {
  it('can be undone and redone', async () => {
    let editor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    render(
      <MDXEditor
        ref={ref}
        markdown="Initial"
        plugins={[
          {
            postInit: (realm) => {
              editor = realm.getValue(rootEditor$)!
            }
          },
          codeBlockPlugin({ codeBlockEditorDescriptors: [{ priority: 0, match: () => true, Editor: () => null }] }),
          toolbarPlugin({ toolbarContents: () => <UndoRedo /> })
        ]}
      />
    )
    act(() => {
      editor.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
      editor.update(
        () => {
          $getRoot().append($createCodeBlockNode({ code: 'a', language: 'js', meta: '' }))
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })
    const lastType = () => editor.read(() => $getRoot().getLastChild()?.getType())
    expect(ref.current!.getMarkdown()).toBe('Initial\n\n```js\na\n```')
    expect(lastType()).toBe('paragraph')

    fireEvent.click(undo())
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toBe('Initial')
    })
    expect(undo()).toBeDisabled()

    fireEvent.click(redo())
    await waitFor(() => {
      expect(ref.current!.getMarkdown()).toBe('Initial\n\n```js\na\n```')
    })
    expect(lastType()).toBe('paragraph')
    expect(redo()).toBeDisabled()
  })
})

describe('nested editor saves', () => {
  it.each([
    ['directive', 'blur', ':::info\nhello\n:::'],
    ['directive', 'nested editor update', ':::info\nhello\n:::'],
    ['jsx', 'blur', '<Grid>\n  hello\n</Grid>'],
    ['jsx', 'nested editor update', '<Grid>\n  hello\n</Grid>']
  ])('adds a root Undo step only when the %s content changed (%s)', async (_kind, trigger, markdown) => {
    let rootEditor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(
      <MDXEditor
        ref={ref}
        markdown={markdown}
        plugins={[
          {
            postInit: (realm) => {
              rootEditor = realm.getValue(rootEditor$)!
            }
          },
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
          jsxPlugin({ jsxComponentDescriptors: [{ name: 'Grid', kind: 'flow', props: [], hasChildren: true, Editor: GenericJsxEditor }] })
        ]}
      />
    )
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(2)
    })
    const history = getPeerDependencyFromEditor<typeof HistoryExtension>(rootEditor, HistoryExtension.name)!.output.historyState.value
    const nestedElement = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[1]
    const nestedEditor = getNearestEditorFromDOMNode(nestedElement)!
    const saveNested = () => {
      act(() => {
        if (trigger === 'blur') {
          fireEvent.blur(nestedElement, { relatedTarget: null })
        } else {
          nestedEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
        }
      })
    }

    // History only pushes the previous state once it has recorded one.
    act(() => {
      rootEditor.update(
        () => {
          $getRoot().append($createParagraphNode().append($createTextNode('after')))
        },
        { discrete: true }
      )
    })
    const undoDepth = history.undoStack.length

    saveNested()
    expect(history.undoStack).toHaveLength(undoDepth)

    act(() => {
      nestedEditor.update(
        () => {
          const paragraph = $getRoot().getFirstChildOrThrow()
          if (!$isParagraphNode(paragraph)) {
            throw new Error('Expected the nested editor to contain a paragraph')
          }
          paragraph.append($createTextNode('x'))
        },
        { discrete: true }
      )
    })
    const rootUndoDepth = history.undoStack.filter((entry) => entry.editor === rootEditor).length
    saveNested()
    expect(history.undoStack).toHaveLength(undoDepth + 1)
    expect(history.undoStack.filter((entry) => entry.editor === rootEditor)).toHaveLength(rootUndoDepth + 1)
    expect(ref.current!.getMarkdown()).toContain('hellox')
  })

  it('keeps admonition screen content and Markdown in sync across repeated undo and redo after blur', async () => {
    let rootEditor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(
      <MDXEditor
        ref={ref}
        markdown={':::note\nin\n:::\n\nend'}
        plugins={[
          {
            postInit: (realm) => {
              rootEditor = realm.getValue(rootEditor$)!
            }
          },
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })
        ]}
      />
    )
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(2)
    })
    const rootElement = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[0]
    const nestedElement = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[1]
    const nestedEditor = getNearestEditorFromDOMNode(nestedElement)!
    const history = getPeerDependencyFromEditor<typeof HistoryExtension>(rootEditor, HistoryExtension.name)!.output.historyState.value

    act(() => {
      nestedEditor.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' one')
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: rootElement }))
      rootEditor.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
    })

    expect(history.undoStack).toHaveLength(1)
    expect(nestedElement.textContent).toBe('in one')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin one\n:::\n\nend')

    const dispatchAndFlush = async (command: typeof UNDO_COMMAND) => {
      await act(async () => {
        rootEditor.dispatchCommand(command, undefined)
        await Promise.resolve()
      })
    }

    await dispatchAndFlush(UNDO_COMMAND)
    expect(nestedElement.textContent).toBe('in')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin\n:::\n\nend')

    await dispatchAndFlush(UNDO_COMMAND)
    expect(nestedElement.textContent).toBe('in')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin\n:::\n\nend')

    await dispatchAndFlush(REDO_COMMAND)
    expect(nestedElement.textContent).toBe('in one')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin one\n:::\n\nend')

    await dispatchAndFlush(REDO_COMMAND)
    expect(nestedElement.textContent).toBe('in one')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin one\n:::\n\nend')
  })

  it('does not oscillate through uncommitted nested edits when undoing after blur', async () => {
    let rootEditor!: LexicalEditor
    const ref = React.createRef<MDXEditorMethods>()
    const { container } = render(
      <MDXEditor
        ref={ref}
        markdown={':::note\nin\n:::\n\nend'}
        plugins={[
          {
            postInit: (realm) => {
              rootEditor = realm.getValue(rootEditor$)!
            }
          },
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })
        ]}
      />
    )
    await waitFor(() => {
      expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(2)
    })
    const rootElement = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[0]
    const nestedElement = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')[1]
    const nestedEditor = getNearestEditorFromDOMNode(nestedElement)!

    act(() => {
      nestedEditor.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' one')
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
      nestedEditor.update(
        () => {
          $getRoot().selectEnd().insertText(' two')
        },
        { discrete: true, tag: HISTORY_PUSH_TAG }
      )
    })

    act(() => {
      nestedEditor.dispatchCommand(BLUR_COMMAND, new FocusEvent('blur', { relatedTarget: rootElement }))
      rootEditor.update(
        () => {
          $getRoot().selectEnd()
        },
        { discrete: true }
      )
    })

    expect(nestedElement.textContent).toBe('in one two')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin one two\n:::\n\nend')

    const dispatchAndFlush = async (command: typeof UNDO_COMMAND) => {
      await act(async () => {
        rootEditor.dispatchCommand(command, undefined)
        await Promise.resolve()
      })
    }

    await dispatchAndFlush(UNDO_COMMAND)
    expect(nestedElement.textContent).toBe('in')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin\n:::\n\nend')

    await dispatchAndFlush(UNDO_COMMAND)
    expect(nestedElement.textContent).toBe('in')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin\n:::\n\nend')

    await dispatchAndFlush(UNDO_COMMAND)
    expect(nestedElement.textContent).toBe('in')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin\n:::\n\nend')

    await dispatchAndFlush(REDO_COMMAND)
    expect(nestedElement.textContent).toBe('in one two')
    expect(ref.current!.getMarkdown()).toBe(':::note\nin one two\n:::\n\nend')
  })
})
