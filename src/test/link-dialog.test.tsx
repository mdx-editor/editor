import { Realm, useRealm } from '@mdxeditor/gurx'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { $getRoot, $isElementNode, $isTextNode } from 'lexical'
import React from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test'
import { activeEditor$, cancelLinkEdit$, MDXEditor, linkDialogPlugin, linkDialogState$, linkPlugin, realmPlugin, toolbarPlugin } from '../'

beforeAll(() => {
  // Radix popper measures its content with ResizeObserver, which jsdom does not implement.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    }
  )
})

const OpenLinkPreview = () => {
  const realm = useRealm()
  return (
    <button
      type="button"
      onClick={() => {
        realm.pub(linkDialogState$, {
          type: 'preview',
          title: '',
          url: 'https://example.com',
          href: 'https://example.com',
          linkNodeKey: 'link-key',
          rectangle: { top: 0, left: 0, width: 10, height: 10 }
        })
      }}
    >
      Open preview
    </button>
  )
}

function renderEditorWithLinkPreview() {
  render(
    <MDXEditor markdown="" plugins={[linkPlugin(), linkDialogPlugin(), toolbarPlugin({ toolbarContents: () => <OpenLinkPreview /> })]} />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Open preview' }))
}

function setClipboard(value: unknown) {
  Object.defineProperty(window.navigator, 'clipboard', { value, configurable: true })
}

// jsdom implements neither command API, so each test opts into the legacy fallback explicitly.
function setExecCommand(execCommand: unknown, queryCommandSupported: unknown = () => true) {
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true })
  Object.defineProperty(document, 'queryCommandSupported', { value: queryCommandSupported, configurable: true })
}

describe('link dialog copy button', () => {
  afterEach(() => {
    Reflect.deleteProperty(window.navigator, 'clipboard')
    Reflect.deleteProperty(document, 'execCommand')
    Reflect.deleteProperty(document, 'queryCommandSupported')
  })

  it('does not render the copy button when neither the Clipboard API nor execCommand can copy', async () => {
    setClipboard(undefined)

    renderEditorWithLinkPreview()

    await screen.findByRole('button', { name: 'Edit link URL' })
    expect(screen.queryByRole('button', { name: 'Copy to clipboard' })).toBeNull()
  })

  it('does not render the copy button when the browser reports the copy command as unsupported', async () => {
    setClipboard(undefined)
    setExecCommand(vi.fn(), () => false)

    renderEditorWithLinkPreview()

    await screen.findByRole('button', { name: 'Edit link URL' })
    expect(screen.queryByRole('button', { name: 'Copy to clipboard' })).toBeNull()
  })

  it('copies the url through the Clipboard API when it is available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const execCommand = vi.fn()
    setClipboard({ writeText })
    setExecCommand(execCommand)

    renderEditorWithLinkPreview()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clipboard' }))

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('https://example.com')
    })
    expect((await screen.findAllByText('Copied!')).length).toBeGreaterThan(0)
    expect(execCommand).not.toHaveBeenCalled()
  })

  it('falls back to execCommand from a focused textarea holding the url when the Clipboard API is unavailable', async () => {
    setClipboard(undefined)
    let copiedText: string | null = null
    const execCommand = vi.fn(() => {
      const active = document.activeElement
      copiedText = active instanceof HTMLTextAreaElement ? active.value.slice(active.selectionStart, active.selectionEnd) : null
      return true
    })
    setExecCommand(execCommand)

    renderEditorWithLinkPreview()

    const copyButton = await screen.findByRole('button', { name: 'Copy to clipboard' })
    copyButton.focus()
    fireEvent.click(copyButton)

    expect(execCommand).toHaveBeenCalledWith('copy')
    expect(copiedText).toBe('https://example.com')
    expect(document.querySelector('textarea')).toBeNull()
    expect(document.activeElement).toBe(copyButton)
    expect((await screen.findAllByText('Copied!')).length).toBeGreaterThan(0)
  })

  it('does not report success when the execCommand fallback fails', async () => {
    setClipboard(undefined)
    const execCommand = vi.fn(() => false)
    setExecCommand(execCommand)

    renderEditorWithLinkPreview()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clipboard' }))

    await waitFor(() => {
      expect(execCommand).toHaveBeenCalledWith('copy')
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByText('Copied!')).toBeNull()
  })

  it('falls back to execCommand when the Clipboard API rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('Document is not focused.', 'NotAllowedError'))
    const execCommand = vi.fn(() => true)
    setClipboard({ writeText })
    setExecCommand(execCommand)

    renderEditorWithLinkPreview()

    fireEvent.click(await screen.findByRole('button', { name: 'Copy to clipboard' }))

    await waitFor(() => {
      expect(execCommand).toHaveBeenCalledWith('copy')
    })
    expect(writeText).toHaveBeenCalledWith('https://example.com')
    expect((await screen.findAllByText('Copied!')).length).toBeGreaterThan(0)
  })
})

it('preserves the link title when cancelling an edit and returning to preview', () => {
  const realm = new Realm()
  realm.pub(linkDialogState$, {
    type: 'edit',
    initialUrl: 'https://example.com',
    url: 'https://example.com',
    title: 'Original title',
    text: 'Example',
    withAnchorText: true,
    linkNodeKey: 'link-key',
    rectangle: { top: 0, left: 0, width: 10, height: 10 }
  })
  realm.pub(cancelLinkEdit$)
  expect(realm.getValue(linkDialogState$)).toMatchObject({ type: 'preview', title: 'Original title' })
})

function setupLinkDialogEditor(markdown: string, selectStart = 0, selectEnd = 0) {
  let realm!: Realm
  const captureRealmPlugin = realmPlugin({
    init(r) {
      realm = r
    }
  })
  render(<MDXEditor markdown={markdown} plugins={[linkPlugin(), linkDialogPlugin(), captureRealmPlugin()]} />)
  const editor = realm.getValue(activeEditor$)!
  let nodeKey = ''
  act(() => {
    editor.update(
      () => {
        const paragraph = $getRoot().getFirstChild()
        const child = $isElementNode(paragraph) ? paragraph.getFirstChild() : null
        if ($isElementNode(child) || $isTextNode(child)) {
          nodeKey = child.getKey()
          child.select(selectStart, selectEnd)
        }
      },
      { discrete: true }
    )
  })
  return { realm, nodeKey, element: editor.getElementByKey(nodeKey)! }
}

function mockElementRect(element: Element, rect: { top: number; left: number; width: number; height: number }) {
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    ...rect,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    x: rect.left,
    y: rect.top,
    toJSON: () => rect
  })
}

describe('link dialog window change handling', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    window.getSelection()?.removeAllRanges()
  })

  it('keeps the edit dialog open and repositions it on resize while editing an existing link', () => {
    const { realm, nodeKey, element } = setupLinkDialogEditor('[Example](https://example.com)')
    const nextRect = { top: 140, left: 60, width: 80, height: 20 }
    mockElementRect(element, nextRect)
    act(() => {
      realm.pub(linkDialogState$, {
        type: 'edit',
        initialUrl: 'https://example.com',
        url: 'https://example.com',
        title: '',
        text: 'Example',
        withAnchorText: true,
        linkNodeKey: nodeKey,
        rectangle: { top: 100, left: 50, width: 80, height: 20 }
      })
    })
    window.getSelection()?.removeAllRanges()
    fireEvent(window, new Event('resize'))
    expect(realm.getValue(linkDialogState$)).toMatchObject({ type: 'edit', linkNodeKey: nodeKey, rectangle: nextRect })
  })

  it('keeps the edit dialog open on resize when creating a link from a text selection', () => {
    const { realm, element } = setupLinkDialogEditor('Hello world', 0, 5)
    const nextRect = { top: 120, left: 40, width: 50, height: 18 }
    mockElementRect(element, { ...nextRect, width: 110 })
    const createRange = document.createRange.bind(document)
    vi.spyOn(document, 'createRange').mockImplementation(() => {
      const range = createRange()
      range.getBoundingClientRect = () => new DOMRect(nextRect.left, nextRect.top, range.toString().length * 10, nextRect.height)
      return range
    })
    act(() => {
      realm.pub(linkDialogState$, {
        type: 'edit',
        initialUrl: '',
        url: '',
        title: '',
        text: '',
        withAnchorText: false,
        linkNodeKey: '',
        rectangle: { top: 80, left: 40, width: 50, height: 18 }
      })
    })
    window.getSelection()?.removeAllRanges()
    fireEvent(window, new Event('resize'))
    expect(realm.getValue(linkDialogState$)).toMatchObject({ type: 'edit', linkNodeKey: '', rectangle: nextRect })
  })

  it('keeps the preview anchored to the link on resize after the editor loses focus', () => {
    const { realm, nodeKey, element } = setupLinkDialogEditor('[Example](https://example.com)')
    const nextRect = { top: 200, left: 80, width: 90, height: 20 }
    mockElementRect(element, nextRect)
    act(() => {
      realm.pub(linkDialogState$, {
        type: 'preview',
        url: 'https://example.com',
        href: 'https://example.com',
        title: '',
        linkNodeKey: nodeKey,
        rectangle: { top: 100, left: 50, width: 90, height: 20 }
      })
    })
    window.getSelection()?.removeAllRanges()
    fireEvent(window, new Event('resize'))
    expect(realm.getValue(linkDialogState$)).toMatchObject({ type: 'preview', linkNodeKey: nodeKey, rectangle: nextRect })
  })

  it('does not reopen a dismissed link preview on window resize', () => {
    const { realm, element } = setupLinkDialogEditor('[Example](https://example.com)')
    const range = document.createRange()
    range.setStart(element.firstChild?.firstChild ?? element, 0)
    range.collapse(true)
    const nativeSelection = window.getSelection()!
    nativeSelection.removeAllRanges()
    nativeSelection.addRange(range)
    act(() => {
      realm.pub(linkDialogState$, { type: 'inactive' })
    })
    fireEvent(window, new Event('resize'))
    expect(realm.getValue(linkDialogState$)).toEqual({ type: 'inactive' })
  })
})
