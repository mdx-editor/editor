import { Realm } from '@mdxeditor/gurx'
import { act, render, waitFor } from '@testing-library/react'
import { $getRoot, BLUR_COMMAND, SELECTION_CHANGE_COMMAND, type LexicalEditor } from 'lexical'
import React from 'react'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { MDXEditor, type MDXEditorMethods } from '../MDXEditor'
import { activeEditor$, editorInFocus$, rootEditor$ } from '../plugins/core'
import { directivesPlugin } from '../plugins/directives'
import { toolbarPlugin } from '../plugins/toolbar'
import { KitchenSinkToolbar } from '../plugins/toolbar/components/KitchenSinkToolbar'

// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function renderAdmonitionEditor(markdown: string) {
  let realm!: Realm
  const ref = React.createRef<MDXEditorMethods>()
  const rendered = render(
    <MDXEditor
      ref={ref}
      markdown={markdown}
      plugins={[
        {
          postInit: (r) => {
            realm = r
          }
        },
        directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
        toolbarPlugin({ toolbarContents: () => <KitchenSinkToolbar /> })
      ]}
    />
  )
  return { ...rendered, realm, ref }
}

async function focusAdmonition(container: HTMLElement) {
  await waitFor(() => {
    expect(container.querySelectorAll('[contenteditable="true"]')).toHaveLength(2)
  })
  const [rootElement, nestedElement] = container.querySelectorAll<HTMLElement>('[contenteditable="true"]')
  const nestedEditor = (nestedElement as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor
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
  })

  afterAll(() => {
    vi.unstubAllGlobals()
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
