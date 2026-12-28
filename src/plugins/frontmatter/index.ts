import { registerProseImports } from '../core/proseImport'
import { realmPlugin } from '../../RealmWithPlugins'
import { ComponentType } from 'react'
import {
  addExportVisitor$,
  addImportVisitor$,
  addLexicalNode$,
  addMdastExtension$,
  addSyntaxExtension$,
  addToMarkdownExtension$,
  createRootEditorSubscription$,
  rootEditor$
} from '../core'
import { Action, Cell, withLatestFrom } from '@mdxeditor/gurx'
import { $getClipboardDataFromSelection, copyToClipboard, setLexicalClipboardDataTransfer } from '@lexical/clipboard'
import { mergeRegister, objectKlassEquals } from '@lexical/utils'
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_BEFORE_CRITICAL,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_LOW,
  COPY_COMMAND,
  CUT_COMMAND,
  getDOMSelectionPoints,
  isSelectionWithinEditor,
  KEY_DOWN_COMMAND,
  LexicalEditor,
  PASTE_COMMAND
} from 'lexical'
import { frontmatterFromMarkdown, frontmatterToMarkdown } from 'mdast-util-frontmatter'
import { frontmatter } from 'micromark-extension-frontmatter'
import { $createFrontmatterNode, $isFrontmatterNode, FrontmatterNode } from './FrontmatterNode'
import { LexicalFrontmatterVisitor } from './LexicalFrontmatterVisitor'
import { MdastFrontmatterVisitor } from './MdastFrontmatterVisitor'
import { FrontmatterEditor, FrontmatterEditorProps } from './FrontmatterEditor'
export * from './FrontmatterNode'
export { FrontmatterEditor, type FrontmatterEditorProps } from './FrontmatterEditor'

/**
 * The component used to edit frontmatter. Defaults to the key-value form.
 * @group Frontmatter
 */
export const frontmatterEditor$ = Cell<ComponentType<FrontmatterEditorProps>>(FrontmatterEditor)

/**
 * Whether the frontmatter dialog is open.
 * @group Frontmatter
 */
export const frontmatterDialogOpen$ = Cell(false)

/**
 * Inserts a frontmatter node at the beginning of the markdown document.
 * @group Frontmatter
 */
export const insertFrontmatter$ = Action((r) => {
  r.sub(r.pipe(insertFrontmatter$, withLatestFrom(rootEditor$)), ([, rootEditor]) => {
    rootEditor?.update(() => {
      const firstItem = $getRoot().getFirstChild()
      if (!$isFrontmatterNode(firstItem)) {
        const fmNode = $createFrontmatterNode('"": ""')
        if (firstItem) {
          firstItem.insertBefore(fmNode)
        } else {
          $getRoot().append(fmNode)
        }
      }
    })
    r.pub(frontmatterDialogOpen$, true)
  })
})

/**
 * Removes the frontmatter node from the markdown document.
 * @group Frontmatter
 */
export const removeFrontmatter$ = Action((r) => {
  r.sub(r.pipe(removeFrontmatter$, withLatestFrom(rootEditor$)), ([, rootEditor]) => {
    rootEditor?.update(() => {
      const firstItem = $getRoot().getFirstChild()
      if ($isFrontmatterNode(firstItem)) {
        firstItem.remove()
      }
    })
    r.pub(frontmatterDialogOpen$, false)
  })
})

/**
 * Whether the markdown document has a frontmatter node.
 * @group Frontmatter
 */
export const hasFrontmatter$ = Cell(false, (r) => {
  r.pub(createRootEditorSubscription$, (rootEditor) => {
    return rootEditor.registerUpdateListener(({ editorState }) => {
      editorState.read(() => {
        r.pub(hasFrontmatter$, $isFrontmatterNode($getRoot().getFirstChild()))
      })
    })
  })
})

function registerFrontmatterClipboard(editor: LexicalEditor) {
  function $bodySelection(activeEditor: LexicalEditor) {
    if (activeEditor !== editor) return null
    const selection = $getSelection()
    const root = $getRoot()
    if (!$isRangeSelection(selection) || selection.isCollapsed() || !$isFrontmatterNode(root.getFirstChild())) return null

    const backward = selection.isBackward()
    const start = backward ? selection.focus : selection.anchor
    if (start.key !== root.getKey() || start.offset !== 0) return null

    // Leave the actual selection intact on copy, including for getSelectionMarkdown().
    const body = selection.clone()
    const bodyStart = backward ? body.focus : body.anchor
    bodyStart.set(root.getKey(), 1, 'element')
    return body
  }

  function $restrictToBody(_event: unknown, activeEditor: LexicalEditor) {
    // Let Lexical handle cut and paste, but keep the metadata out of the replaced range.
    const body = $bodySelection(activeEditor)
    if (body) $setSelection(body)
    return false
  }

  return mergeRegister(
    editor.registerCommand(
      COPY_COMMAND,
      (event, activeEditor) => {
        const body = $bodySelection(activeEditor)
        if (!body) return false
        if (!objectKlassEquals(event, ClipboardEvent)) {
          // Lexical's temporary copy listener runs before this handler and otherwise reads the full selection.
          void copyToClipboard(editor, null, $getClipboardDataFromSelection(body))
          return true
        }
        if (!event.clipboardData) return false
        const root = editor.getRootElement()
        const selection = root?.ownerDocument.getSelection()
        if (!selection) return false
        const { anchorNode, focusNode } = getDOMSelectionPoints(selection, root)
        if (anchorNode && focusNode && !isSelectionWithinEditor(editor, anchorNode, focusNode)) return false
        event.preventDefault()
        setLexicalClipboardDataTransfer(event.clipboardData, $getClipboardDataFromSelection(body))
        return true
      },
      COMMAND_PRIORITY_LOW
    ),
    editor.registerCommand(CUT_COMMAND, $restrictToBody, COMMAND_PRIORITY_LOW),
    // Limit the selection before the critical image upload handler consumes the paste.
    editor.registerCommand(PASTE_COMMAND, $restrictToBody, COMMAND_PRIORITY_BEFORE_CRITICAL)
  )
}

/**
 * A plugin that adds support for frontmatter.
 * @group Frontmatter
 */
export const frontmatterPlugin = realmPlugin<{
  /** Overrides the default key-value form. */
  FrontmatterEditor?: ComponentType<FrontmatterEditorProps>
}>({
  init: (realm, params) => {
    const syntax = frontmatter()
    const mdast = frontmatterFromMarkdown('yaml')
    registerProseImports(syntax, mdast, FrontmatterNode, MdastFrontmatterVisitor)
    realm.pub(createRootEditorSubscription$, registerFrontmatterClipboard)
    realm.pubIn({
      [frontmatterEditor$]: params?.FrontmatterEditor ?? FrontmatterEditor,
      [addMdastExtension$]: mdast,
      [addSyntaxExtension$]: syntax,
      [addLexicalNode$]: FrontmatterNode,
      [addImportVisitor$]: MdastFrontmatterVisitor,
      [addExportVisitor$]: LexicalFrontmatterVisitor,
      [addToMarkdownExtension$]: frontmatterToMarkdown('yaml'),
      [createRootEditorSubscription$]: (editor: LexicalEditor) => {
        return editor.registerCommand<KeyboardEvent>(
          KEY_DOWN_COMMAND,
          (event) => {
            let shouldPrevent = false

            editor.read(() => {
              const selection = $getSelection()

              if ($isRangeSelection(selection)) {
                if (selection.isCollapsed() && selection.anchor.offset === 0 && selection.focus.offset === 0 && event.key === 'Backspace') {
                  let node = selection.getNodes().at(0) ?? null
                  if ($isTextNode(node)) {
                    node = node.getParent()
                  }
                  const prevSibling = node?.getPreviousSibling()
                  if ($isFrontmatterNode(prevSibling)) {
                    shouldPrevent = true
                    event.preventDefault()
                  }
                } else {
                  const firstNode = selection.getNodes()[0]
                  if ($isFrontmatterNode(firstNode)) {
                    const yaml = firstNode.getYaml()
                    setTimeout(() => {
                      editor.update(
                        () => {
                          const firstItem = $getRoot().getFirstChild()
                          if (!$isFrontmatterNode(firstItem)) {
                            $getRoot().splice(0, 0, [$createFrontmatterNode(yaml)])
                          }
                        },
                        { discrete: true }
                      )
                    })
                  }
                }
              }
            })

            // oxlint-disable-next-line typescript/no-unnecessary-condition
            if (shouldPrevent) {
              return true
            }

            return false
          },
          COMMAND_PRIORITY_CRITICAL
        )
      }
    })
  },
  update: (realm, params) => {
    realm.pub(frontmatterEditor$, params?.FrontmatterEditor ?? FrontmatterEditor)
  }
})
