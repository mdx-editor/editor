/* oxlint-disable typescript/no-unsafe-argument */
import { renderPluginChildren } from './renderPluginChildren'
import {
  isHTMLElement,
  $addUpdateTag,
  $getNodeByKey,
  $getRoot,
  BLUR_COMMAND,
  HISTORIC_TAG,
  SKIP_DOM_SELECTION_TAG,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  DecoratorNode,
  EditorConfig,
  KEY_BACKSPACE_COMMAND,
  LexicalEditor,
  LexicalEditorWithDispose
} from 'lexical'
import * as Mdast from 'mdast'
import { inlineContent } from '../../utils/inlineContent'
import { Node } from 'unist'
import React from 'react'
import {
  NESTED_EDITOR_UPDATED_COMMAND,
  activeEditor$,
  codeBlockEditorDescriptors$,
  defaultCodeBlockLanguage$,
  directiveDescriptors$,
  editorInFocus$,
  exportVisitors$,
  importVisitors$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  lexicalTheme$,
  nestedEditorChildren$,
  rootEditor$,
  toMarkdownExtensions$,
  historyState$,
  usedLexicalNodes$,
  useTranslation
} from '.'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import classNames from 'classnames'
import { exportLexicalTreeToMdast } from '../../exportMarkdownFromLexical'
import { importMdastTreeToLexical } from '../../importMarkdownToLexical'
import styles from '../../styles/ui.module.css'
import { mergeRegister } from '@lexical/utils'
import { VoidEmitter } from '../../utils/voidEmitter'
import { isPartOftheEditorUI } from '../../utils/isPartOftheEditorUI'
import { isMdastEqualIgnoringPositions } from '../../utils/mdastEquality'
import { captureFocus, registerEditorFocus, saveAfterEditorUI } from './editorFocus'
import { useCellValues, usePublisher, useRealm } from '@mdxeditor/gurx'
import { type UnsavedNode, hasUnsavedEdits, markAsSaved, registerUnsavedNodeReader } from './unsavedNode'
import { collapseNestedEditorHistory, createExtensionEditor, editorHasSharedHistory } from './lexicalExtensions'

/**
 * The value of the {@link NestedEditorsContext} React context.
 * @group Custom Editor Primitives
 */
export interface NestedEditorsContextValue<T extends Node> {
  /**
   * The parent lexical editor
   */
  parentEditor: LexicalEditor
  /**
   * The parent editor config
   */
  config: EditorConfig
  /**
   * The mdast node that is being edited
   */
  mdastNode: T
  /**
   * The lexical node that is being edited
   */
  lexicalNode: DecoratorNode<any> & {
    /**
     * Use this method to update the mdast node. This will also update the mdast tree of the parent editor.
     */
    setMdastNode: (mdastNode: any) => void
    getMdastNode?: () => Node
  }
  /**
   * Subscribe to the emitter and implement the logic to focus the custom editor.
   */
  focusEmitter: VoidEmitter
}

/**
 * Use this context to provide the necessary values to the {@link NestedLexicalEditor} React component.
 * Place it as a wrapper in your custom lexical node decorators.
 * @group Custom Editor Primitives
 */
export const NestedEditorsContext = React.createContext<NestedEditorsContextValue<Node> | undefined>(undefined)

/**
 * A hook to get the current {@link NestedEditorsContext} value. Use this in your custom editor components.
 * @group Custom Editor Primitives
 */
export function useNestedEditorContext<T extends Mdast.RootContent>() {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Custom decorators supply the node type through a shared React context.
  const context = React.useContext(NestedEditorsContext) as NestedEditorsContextValue<T> | undefined
  if (!context) {
    throw new Error('useNestedEditor must be used within a NestedEditorsProvider')
  }
  return context
}

/**
 * A hook that returns a function that can be used to update the mdast node. Use this in your custom editor components.
 * @group Custom Editor Primitives
 */
export function useMdastNodeUpdater<T extends Mdast.RootContent>() {
  const { parentEditor, mdastNode, lexicalNode } = useNestedEditorContext<T>()

  return function updateMdastNode(node: Partial<T>) {
    parentEditor.update(
      () => {
        $addUpdateTag('history-push')
        if (lexicalNode.isAttached()) {
          lexicalNode.getLatest().setMdastNode({ ...mdastNode, ...node })
        }
      },
      { discrete: true }
    )
    parentEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
  }
}

/**
 * A hook that returns a function that removes the lexical node from the editor.
 * @group Custom Editor Primitives
 */
export function useLexicalNodeRemove() {
  const { parentEditor, lexicalNode } = useNestedEditorContext()

  return () => {
    parentEditor.update(() => {
      const node = $getNodeByKey(lexicalNode.getKey())
      node!.selectNext()
      node!.remove()
    })
  }
}

/**
 * A nested editor React component that allows editing of the contents of complex markdown nodes that have nested markdown content (for example, custom directives or JSX elements).
 *
 * @example
 * You can use a type param to specify the type of the mdast node
 *
 * ```tsx
 *
 * interface CalloutDirectiveNode extends LeafDirective {
 *   name: 'callout'
 *   children: Mdast.PhrasingContent[]
 * }
 *
 * return <NestedLexicalEditor<CalloutDirectiveNode> getContent={node => node.children} getUpdatedMdastNode={(node, children) => ({ ...node, children })} />
 * ```
 * @group Custom Editor Primitives
 */
export const NestedLexicalEditor = function <T extends Mdast.RootContent>(props: {
  /**
   * A function that returns the phrasing content of the mdast node. In most cases, this will be the `children` property of the mdast node, but you can also have multiple nested nodes with their own children.
   */
  getContent: (mdastNode: T) => Mdast.RootContent[]

  /**
   * A function that should return the updated mdast node based on the original mdast node and the new content (serialized as mdast tree) produced by the editor.
   */
  getUpdatedMdastNode: (mdastNode: T, children: Mdast.RootContent[]) => T

  /**
   * Props passed to the {@link https://github.com/facebook/lexical/blob/main/packages/lexical-react/src/LexicalContentEditable.tsx | ContentEditable} component.
   */
  contentEditableProps?: React.ComponentProps<typeof ContentEditable>

  /**
   * Whether or not the editor edits blocks (multiple paragraphs)
   */
  block?: boolean
}) {
  const { getContent, getUpdatedMdastNode, contentEditableProps, block = false } = props
  const { parentEditor, mdastNode, lexicalNode, focusEmitter } = useNestedEditorContext<T>()
  const updateMdastNode = useMdastNodeUpdater<T>()
  const removeNode = useLexicalNodeRemove()
  const t = useTranslation()
  const content = getContent(mdastNode)
  const realm = useRealm()

  const [
    rootEditor,
    importVisitors,
    exportVisitors,
    usedLexicalNodes,
    jsxComponentDescriptors,
    directiveDescriptors,
    codeBlockEditorDescriptors,
    defaultCodeBlockLanguage,
    jsxIsAvailable,
    nestedEditorChildren,
    lexicalTheme
  ] = useCellValues(
    rootEditor$,
    importVisitors$,
    exportVisitors$,
    usedLexicalNodes$,
    jsxComponentDescriptors$,
    directiveDescriptors$,
    codeBlockEditorDescriptors$,
    defaultCodeBlockLanguage$,
    jsxIsAvailable$,
    nestedEditorChildren$,
    lexicalTheme$
  )

  const setEditorInFocus = usePublisher(editorInFocus$)

  const [editor, setEditor] = React.useState<LexicalEditorWithDispose | null>(null)

  React.useEffect(() => {
    // Parent updates replace the decorator while its nested editor stays mounted.
    const focused = realm.getValue(editorInFocus$)
    if (editor && focused?.editorRef === editor && focused.rootNode !== lexicalNode) {
      setEditorInFocus({ ...focused, rootNode: lexicalNode })
    }
  }, [editor, lexicalNode, realm, setEditorInFocus])

  const $loadContent = React.useCallback(() => {
    let theContent: Mdast.PhrasingContent[] | Mdast.RootContent[] = content
    if (block) {
      if (theContent.length === 0) {
        theContent = [{ type: 'paragraph', children: [] }]
      }
    } else {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Inline editor descriptors supply phrasing children, including custom MDX nodes.
      theContent = [{ type: 'paragraph', children: content as Mdast.PhrasingContent[] }]
    }

    importMdastTreeToLexical({
      root: $getRoot().clear(),
      mdastRoot: {
        type: 'root',
        children: theContent
      },
      visitors: importVisitors,
      directiveDescriptors,
      codeBlockEditorDescriptors,
      defaultCodeBlockLanguage,
      jsxComponentDescriptors
    })
  }, [block, content, importVisitors, directiveDescriptors, codeBlockEditorDescriptors, defaultCodeBlockLanguage, jsxComponentDescriptors])

  const $exportContent = React.useCallback(
    (unsavedNode: UnsavedNode | null = null) => {
      const mdast = exportLexicalTreeToMdast({
        root: $getRoot(),
        visitors: exportVisitors,
        jsxComponentDescriptors,
        jsxIsAvailable,
        addImportStatements: false,
        unsavedNode
      })
      return block ? mdast.children : inlineContent(mdast, realm.getValue(toMarkdownExtensions$))
    },
    [exportVisitors, jsxComponentDescriptors, jsxIsAvailable, block, realm]
  )

  // Undo can restore the parent without restoring the nested editor. An unrelated
  // parent render must leave the local draft and its selection alone.
  const persistedContent = React.useRef(content)
  React.useLayoutEffect(() => {
    if (!editor || isMdastEqualIgnoringPositions(persistedContent.current, content)) return
    persistedContent.current = content
    markAsSaved(editor)
    if (
      isMdastEqualIgnoringPositions(
        editor.getEditorState().read(() => $exportContent()),
        content
      )
    )
      return
    editor.update($loadContent, { discrete: true, tag: [HISTORIC_TAG, SKIP_DOM_SELECTION_TAG] })
    markAsSaved(editor)
  }, [editor, content, $exportContent, $loadContent])

  React.useEffect(() => {
    if (!rootEditor) {
      return undefined
    }
    const nestedEditor = createExtensionEditor({
      name: '@mdxeditor/nested',
      nodes: usedLexicalNodes,
      theme: lexicalTheme,
      namespace: 'NestedEditor',
      parentEditor,
      historyMode: editorHasSharedHistory(rootEditor) ? 'nested-shared' : 'nested-external',
      historyState: realm.getValue(historyState$),
      initialEditorState: $loadContent
    })
    // oxlint-disable-next-line react/set-state-in-effect -- The composer needs the editor created after commit and disposed on unmount.
    setEditor(nestedEditor)
    return () => {
      if (realm.getValue(editorInFocus$)?.editorRef === nestedEditor) {
        setEditorInFocus(null)
      }
      if (realm.getValue(activeEditor$) === nestedEditor) {
        realm.pub(activeEditor$, rootEditor)
      }
      nestedEditor.dispose()
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies -- Recreating the editor on configuration changes would discard local edits and history.
  }, [])

  // A new node is focused right after it is inserted, before this editor exists or tracks its focus.
  const readyEditor = React.useRef<LexicalEditor | null>(null)
  const pendingFocus = React.useRef<(() => boolean) | null>(null)
  React.useLayoutEffect(() => {
    focusEmitter.subscribe(() => {
      if (readyEditor.current) readyEditor.current.focus()
      else pendingFocus.current = captureFocus(parentEditor)
    })
    return () => {
      focusEmitter.subscribe(() => undefined)
    }
  }, [focusEmitter, parentEditor])

  React.useEffect(() => {
    if (!editor) {
      return undefined
    }
    function updateParentNode() {
      editor!.getEditorState().read(() => {
        const updatedContent = $exportContent()
        const updatedMdastNode = getUpdatedMdastNode(structuredClone(mdastNode), updatedContent)
        const currentMdastNode = parentEditor.getEditorState().read(() => {
          return lexicalNode.isAttached() ? lexicalNode.getLatest().getMdastNode?.() : undefined
        })
        // Blur and view mode switches save unconditionally. Rewriting an
        // unchanged node would push an extra root Undo step. Also skip saving
        // if a parent undo/redo already changed the persisted node before
        // React reconciled this nested editor.
        if (
          currentMdastNode &&
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- lexicalNode.getMdastNode returns the MDAST node matching T.
          (!isMdastEqualIgnoringPositions(getContent(currentMdastNode as T), persistedContent.current) ||
            isMdastEqualIgnoringPositions(currentMdastNode, updatedMdastNode))
        ) {
          return
        }
        persistedContent.current = updatedContent
        collapseNestedEditorHistory(editor!, parentEditor)
        updateMdastNode(updatedMdastNode)
      })
    }

    return mergeRegister(
      registerEditorFocus(realm, editor, lexicalNode),
      registerUnsavedNodeReader(editor, (unsavedChild) => {
        const current = parentEditor.getEditorState().read(() => {
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The decorator supplies this node type through the context.
          return (lexicalNode.isAttached() ? lexicalNode.getLatest().getMdastNode?.() : undefined) as T | undefined
        })
        // The parent can replace the content before React passes it to this editor.
        if (!current || !isMdastEqualIgnoringPositions(getContent(current), persistedContent.current)) return null
        if (!unsavedChild && !hasUnsavedEdits(editor, () => $exportContent())) return null
        return editor.getEditorState().read(() => {
          const updated = { ...current, ...getUpdatedMdastNode(structuredClone(current), $exportContent(unsavedChild)) }
          return isMdastEqualIgnoringPositions(current, updated) ? null : { key: lexicalNode.getKey(), mdastNode: updated }
        })
      }),
      editor.registerCommand(
        BLUR_COMMAND,
        (payload) => {
          const relatedTarget = isHTMLElement(payload.relatedTarget) ? payload.relatedTarget : null
          if (isPartOftheEditorUI(relatedTarget, rootEditor!.getRootElement()!)) {
            saveAfterEditorUI(editor, rootEditor!.getRootElement()!)
            return false
          }
          updateParentNode()
          // Toolbar actions keep targeting this editor after focus leaves the editor
          // UI, so the toolbar keeps showing its controls (#469).
          if (rootEditor!.getRootElement()?.contains(relatedTarget)) {
            setEditorInFocus(null)
          }
          return true
        },
        COMMAND_PRIORITY_EDITOR
      ),
      // triggered by codemirror
      editor.registerCommand(
        NESTED_EDITOR_UPDATED_COMMAND,
        () => {
          updateParentNode()
          return true
        },
        COMMAND_PRIORITY_EDITOR
      ),
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        (_, commandEditor) => {
          const editorElement = commandEditor.getRootElement()
          // the innerText here is actually the text before backspace takes effect.
          if (editorElement?.innerText === '\n') {
            removeNode()
            return true
          }
          return false
        },
        COMMAND_PRIORITY_CRITICAL
      )
    )
  }, [
    $exportContent,
    editor,
    getContent,
    getUpdatedMdastNode,
    lexicalNode,
    mdastNode,
    parentEditor,
    removeNode,
    realm,
    setEditorInFocus,
    updateMdastNode,
    rootEditor
  ])

  // Must stay below the effect that calls registerEditorFocus.
  React.useEffect(() => {
    if (!editor) return
    readyEditor.current = editor
    const pending = pendingFocus.current
    pendingFocus.current = null
    if (pending?.()) editor.focus()
  }, [editor])

  if (!editor) {
    return null
  }

  return (
    <LexicalExtensionEditorComposer initialEditor={editor}>
      <RichTextPlugin
        contentEditable={
          <ContentEditable
            ariaLabel={t('contentArea.nestedEditor', 'Component content')}
            {...contentEditableProps}
            className={classNames(styles.nestedEditor, contentEditableProps?.className)}
          />
        }
        placeholder={null}
        ErrorBoundary={LexicalErrorBoundary}
      />
      {renderPluginChildren(nestedEditorChildren)}
    </LexicalExtensionEditorComposer>
  )
}
