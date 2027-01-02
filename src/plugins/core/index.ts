import { isProseImport } from './proseImport'
import { realmPlugin } from '../../RealmWithPlugins'
import { createEmptyHistoryState } from '@lexical/history'
import { $isHeadingNode, HeadingTagType } from '@lexical/rich-text'
import { $isListItemNode } from '@lexical/list'
import { $setBlocksType } from '@lexical/selection'
import { $findMatchingParent, $insertNodeToNearestRoot, $wrapNodeInElement } from '@lexical/utils'
import { Cell, NodeRef, Realm, Signal, filter, map, scan, useCellValue, withLatestFrom } from '@mdxeditor/gurx'
import {
  $caretFromPoint,
  isDOMNode,
  $copyNode,
  $createParagraphNode,
  $getCollapsedCaretRange,
  $getNodeByKey,
  $getRoot,
  $onUpdate,
  $getSelection,
  $insertNodes,
  $isRangeSelection,
  $isTextPointCaret,
  $isRootOrShadowRoot,
  $setCompositionKey,
  $setSelection,
  $setSelectionFromCaretRange,
  $splitAtPointCaretNext,
  BLUR_COMMAND,
  COMMAND_PRIORITY_BEFORE_EDITOR,
  COMMAND_PRIORITY_CRITICAL,
  DecoratorNode,
  EditorState,
  EditorThemeClasses,
  ElementNode,
  FORMAT_TEXT_COMMAND,
  HISTORY_MERGE_TAG,
  INSERT_PARAGRAPH_COMMAND,
  Klass,
  KlassConstructor,
  LexicalEditor,
  LexicalNode,
  LexicalNodeReplacement,
  ParagraphNode,
  PointCaret,
  RangeSelection,
  TextFormatType,
  TextNode,
  createCommand
} from 'lexical'
import * as Mdast from 'mdast'

import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmStrikethroughFromMarkdown, gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough'
import { highlightMarkFromMarkdown, highlightMarkToMarkdown } from 'mdast-util-highlight-mark'

import { mdxJsxFromMarkdown, mdxJsxToMarkdown } from 'mdast-util-mdx-jsx'
import { highlightMark } from 'micromark-extension-highlight-mark'
import { mdxJsx } from 'micromark-extension-mdx-jsx'
import { mdxMd } from 'micromark-extension-mdx-md'
import React from 'react'
import { LexicalConvertOptions, ToMarkdownExtension, exportMarkdownFromLexical } from '../../exportMarkdownFromLexical'
import {
  ImportPoint,
  MarkdownParseError,
  MarkdownParseOptions,
  MdastExtension,
  MdastImportVisitor,
  UnrecognizedMarkdownConstructError,
  importMarkdownToLexical
} from '../../importMarkdownToLexical'
import { markdownReplacement$ } from './markdownReplacement'
import { draftDependencies, readUnsavedNode } from './unsavedNode'
import { JsxKindMismatchError, type JsxKindMismatchPolicy } from '../jsx/reconcileJsxKind'
import { trimMarkdown } from '@/utils/trimMarkdown'
import { noop } from '../../utils/fp'
import type { JsxComponentDescriptor } from '../jsx'
import { $isGenericHTMLNode, GenericHTMLNode } from './GenericHTMLNode'
import { LexicalGenericHTMLVisitor } from './LexicalGenericHTMLNodeVisitor'
import { registerAllowedUnsafeHtmlTags, UnsafeHTMLTag } from './htmlSanitization'
import { LexicalLinebreakVisitor } from './LexicalLinebreakVisitor'
import { LexicalParagraphVisitor } from './LexicalParagraphVisitor'
import { LexicalRootVisitor } from './LexicalRootVisitor'
import { LexicalTextVisitor } from './LexicalTextVisitor'
import { MdastBreakVisitor } from './MdastBreakVisitor'
import { formattingVisitors } from './MdastFormattingVisitor'
import { MdastHTMLVisitor } from './MdastHTMLVisitor'
import { MdastParagraphVisitor } from './MdastParagraphVisitor'
import { MdastRootVisitor } from './MdastRootVisitor'
import { MdastTextVisitor } from './MdastTextVisitor'
import { DirectiveDescriptor } from '../directives'
import { CodeBlockEditorDescriptor } from '../codeblock'
import { comment, commentFromMarkdown } from '../../mdastUtilHtmlComment'
import { lexicalTheme } from '../../styles/lexicalTheme'
import { FORMAT } from '../../FormatConstants'
import { IconKey } from '../../defaultSvgIcons'
import { registerRealmCleanup } from '../../realmSession'
import { captureFocus, registerEditorFocus, registerSelectionUpdates, runWithSelection } from './editorFocus'
import { createExtensionEditor } from './lexicalExtensions'
export * from './MdastHTMLNode'
export * from './GenericHTMLNode'
export { UNSAFE_HTML_TAGS, type UnsafeHTMLTag } from './htmlSanitization'

export type AdditionalLexicalNode = KlassConstructor<typeof LexicalNode> | LexicalNodeReplacement

/**
 * A function that subscribes to Lexical editor updates or events, and retursns an unsubscribe function.
 * @group Core
 */
export type EditorSubscription = (activeEditor: LexicalEditor) => () => void
type Teardowns = ((() => void) | undefined)[]

/**
 * The type of the block that the current selection is in.
 * @group Core
 */
export type BlockType = 'paragraph' | 'quote' | HeadingTagType | ''

/**
 * The type of the editor being edited currently. Custom editors can override this, so that the toolbar can change its contents.
 * @group Core
 */
export interface EditorInFocus {
  editorType: string
  rootNode: LexicalNode | null
  editorRef: unknown
}

export const NESTED_EDITOR_UPDATED_COMMAND = createCommand<undefined>('NESTED_EDITOR_UPDATED_COMMAND')

/**
 * Holds a reference to the root Lexical editor instance.
 * @group Core
 */
export const rootEditor$ = Cell<LexicalEditor | null>(null)

/**
 * Holds a reference to the current Lexical editor instance - can be the root editor or a nested editor.
 * @group Core
 */
export const activeEditor$ = Cell<LexicalEditor | null>(null, (realm) => {
  // Rebind commands before consumer observers run. A throwing observer stops Gurx propagation.
  realm.sub(activeEditor$, (editor) => {
    realm.pub(subscriptionEditor$, editor)
  })
})
const subscriptionEditor$ = Cell<LexicalEditor | null>(null)

/**
 * Holds the CSS class name of the content editable element.
 * @group Core
 */
export const contentEditableClassName$ = Cell('')

/**
 * Holds the spellcheck value of the content editable element.
 * @group Core
 */
export const spellCheck$ = Cell(true)

/**
 * Holds the readOnly state of the editor.
 * @group Core
 */
export const readOnly$ = Cell(false, (r) => {
  r.sub(r.pipe(readOnly$, withLatestFrom(rootEditor$)), ([readOnly, rootEditor]) => {
    rootEditor?.setEditable(!readOnly)
  })
})

/** @internal */
export const placeholder$ = Cell<React.ReactNode>('')

/** @internal */
export const autoFocus$ = Cell<boolean | { defaultSelection?: 'rootStart' | 'rootEnd'; preventScroll?: boolean }>(false)

/**
 * Holds whether the editor is in focus or not.
 * @group Core
 */
export const inFocus$ = Cell(false)

/**
 * Holds the current format of the selection.
 * @group Core
 */
export const currentFormat$ = Cell(0 as FORMAT)

/**
 * Emits a processing error when such happens
 * @group Core
 */
export const markdownProcessingError$ = Cell<{ error: string; source: string } | null>(null)

/** @internal */
export const markdownErrorSignal$ = Signal<{ error: string; source: string }>((r) => {
  r.link(
    r.pipe(
      markdownProcessingError$,
      filter((e) => e !== null)
    ),
    markdownErrorSignal$
  )
})

/**
 * Applies the published format to the current selection.
 * @group Core
 */
export const applyFormat$ = Signal<TextFormatType>((r) => {
  r.sub(r.pipe(applyFormat$, withLatestFrom(activeEditor$)), ([format, theEditor]) => {
    runWithSelection(theEditor, (editor) => {
      editor.dispatchCommand(FORMAT_TEXT_COMMAND, format)
    })
  })
})

/**
 * Holds the current selection.
 * @group Core
 */
export const currentSelection$ = Cell<RangeSelection | null>(null, (r) => {
  r.sub(currentSelection$, (selection) => {
    if (!selection) {
      return
    }

    const anchorNode = selection.anchor.getNode()
    let element =
      anchorNode.getKey() === 'root'
        ? anchorNode
        : $findMatchingParent(anchorNode, (e) => {
            const parent = e.getParent()
            return parent !== null && $isRootOrShadowRoot(parent)
          })

    element ??= anchorNode.getTopLevelElementOrThrow()

    const type = element.getType()
    const blockType = $isHeadingNode(element) ? element.getTag() : type === 'paragraph' || type === 'quote' ? type : ''
    r.pub(currentBlockType$, blockType)
  })
})

/** @internal */
export const initialMarkdown$ = Cell('')

/**
 * Holds the current markdown value.
 * @group Core
 */
export const markdown$ = Cell('')

export const initialMarkdownNormalize$ = Cell(false)
/** @internal */
const markdownSignal$ = Signal<string>((r) => {
  r.link(markdown$, markdownSignal$)
  r.sub(initialMarkdown$, (md) => {
    r.pubIn({
      [initialMarkdownNormalize$]: true,
      [markdown$]: md
    })
  })
})

const hasChangeHandler$ = Cell(false)

// A draft and the parent save on blur can produce the same Markdown. Track it even while setMarkdown mutes changes.
const markdownForChange$ = Cell('', (r) => {
  r.link(
    r.pipe(
      markdownSignal$,
      map((value) => {
        // Parent edits, such as changing an admonition's type, can leave its draft in place.
        if (!r.getValue(hasChangeHandler$) || !r.getValue(activeEditor$)?._parentEditor || r.getValue(viewMode$) !== 'rich-text')
          return value
        return getCurrentMarkdown(r)
      })
    ),
    markdownForChange$
  )
})

const mutableMarkdownSignal$ = Signal<string>((r) => {
  r.link(
    r.pipe(
      markdownForChange$,
      withLatestFrom(muteChange$),
      filter(([, muted]) => !muted),
      map(([value]) => value)
    ),
    mutableMarkdownSignal$
  )
}, true)

/**
 * Contains the currently registered import visitors.
 * @group Core
 */
export const importVisitors$ = Cell<MdastImportVisitor<Mdast.Nodes>[]>([])
/**
 * Contains the currently registered lexical nodes.
 * @group Core
 */
export const usedLexicalNodes$ = Cell<Klass<LexicalNode>[]>([])
/**
 * The nodes the root editor is created with, including `additionalLexicalNodes`.
 * @internal
 */
export const rootEditorNodes$ = Cell<AdditionalLexicalNode[]>([])
/**
 * The maxLength plugin publishes its limit here.
 * @internal
 */
export const maxLength$ = Cell(Infinity)
/** @internal */
export const SET_MARKDOWN_TAG = 'mdxeditor:set-markdown'
/** @internal */
export const canEstimateTextLength$ = Cell<(markdown: string) => boolean>(() => false)
export const syntaxExtensions$ = Cell<MarkdownParseOptions['syntaxExtensions']>([])
/** @internal */
export const mdastExtensions$ = Cell<MdastExtension[]>([])

// export configuration
/**
 * Contains the currently registered export visitors.
 * @group Core
 */
export const exportVisitors$ = Cell<NonNullable<LexicalConvertOptions['visitors']>>([])
/** @internal */
export const toMarkdownExtensions$ = Cell<ToMarkdownExtension[]>([])
/** @internal */
export const toMarkdownOptions$ = Cell<NonNullable<LexicalConvertOptions['toMarkdownOptions']>>({})

/**
 * This JSX plugin will fill this value.
 * @group JSX
 */
export const jsxIsAvailable$ = Cell(false)

/**
 * Contains the currently registered JSX component descriptors.
 * @group JSX
 */
export const jsxComponentDescriptors$ = Cell<JsxComponentDescriptor[]>([])

/**
 * Controls how parsed JSX node kinds are reconciled with component descriptors.
 * @group JSX
 */
export const jsxKindMismatchPolicy$ = Cell<JsxKindMismatchPolicy>('source')

/**
 * Contains the currently registered Markdown directive descriptors.
 * @group Directive
 */
export const directiveDescriptors$ = Cell<DirectiveDescriptor[]>([])

/**
 * Contains the currently registered code block descriptors.
 * @group Code Block
 */
export const codeBlockEditorDescriptors$ = Cell<CodeBlockEditorDescriptor[]>([])

/**
 * The default code block language. Used both when inserting a new code block without an explicit language, and as a
 * fallback at import time when a fence's own language doesn't match any registered descriptor.
 * @group Code Block
 */
export const defaultCodeBlockLanguage$ = Cell<string>('')

/**
 * A reference to a DOM element. used for the various popups, dialogs, and tooltips
 * @group Core
 */
export const editorRootElementRef$ = Cell<React.RefObject<HTMLDivElement> | null>(null, (realm) => {
  realm.link(
    realm.pipe(
      editorRootElementRef$,
      map((ref) => ref?.current ?? null)
    ),
    popupContainer$
  )
})

/** @internal */
export const popupContainer$ = Cell<HTMLDivElement | null>(null)

/**
 * @group Core
 */
export const editorWrapperElementRef$ = Cell<React.RefObject<HTMLDivElement> | null>(null)

/**
 * The text direction of the editor, read from the `dir` of the editor's ancestors.
 * Radix primitives (toolbar, select) use it so they follow the host's direction instead of defaulting to LTR.
 * @group Core
 */
export const editorDirection$ = Cell<'ltr' | 'rtl'>('ltr')

/**
 * A reference to the content editable element.
 * @group Core
 */
export const contentEditableRef$ = Cell<React.RefObject<HTMLDivElement> | null>(null)

/**
 * Registers a lexical node to be used in the editor.
 * @group Core
 */
export const addLexicalNode$ = Appender(usedLexicalNodes$)

/**
 * Registers a visitor to be used when importing markdown.
 * @group Markdown Processing
 */
export const addImportVisitor$ = Appender(importVisitors$)

/**
 * Adds a syntax extension to the markdown parser.
 * @group Markdown Processing
 */
export const addSyntaxExtension$ = Appender(syntaxExtensions$)

/**
 * Adds a mdast extension to the markdown parser.
 * @group Markdown Processing
 */
export const addMdastExtension$: NodeRef<MdastExtension | MdastExtension[]> = Appender(mdastExtensions$)

/**
 * Adds an export visitor to be used when exporting markdown from the Lexical tree.
 * @group Markdown Processing
 */
export const addExportVisitor$ = Appender(exportVisitors$)

/**
 * Adds a markdown to string extension to be used when exporting markdown from the Lexical tree.
 * @group Markdown Processing
 */
export const addToMarkdownExtension$: NodeRef<ToMarkdownExtension | ToMarkdownExtension[]> = Appender(toMarkdownExtensions$)

export const muteChange$ = Cell(false)

function exportOptions(r: Realm) {
  return {
    visitors: r.getValue(exportVisitors$),
    jsxComponentDescriptors: r.getValue(jsxComponentDescriptors$),
    toMarkdownExtensions: r.getValue(toMarkdownExtensions$),
    toMarkdownOptions: r.getValue(toMarkdownOptions$),
    jsxIsAvailable: r.getValue(jsxIsAvailable$)
  }
}

const draftExports = new WeakMap<Realm, { inputs: unknown[]; markdown: string }>()

/**
 * Table cells and other nested editors save on blur. Returns the markdown with the text the user is still typing in them,
 * without saving it, so that reading the value does not affect undo, focus or `onChange`.
 * @internal
 */
export function getCurrentMarkdown(r: Realm): string {
  const rootEditor = r.getValue(rootEditor$)
  const active = r.getValue(activeEditor$)
  if (!rootEditor || !active?._parentEditor || r.getValue(markdownProcessingError$) !== null) return r.getValue(markdown$)

  // A controlled editor can read and echo the draft several times before the next edit.
  const rootState = rootEditor.getEditorState()
  const options = exportOptions(r)
  const inputs = [rootState, ...Object.values(options), ...draftDependencies(active)]
  const cached = draftExports.get(r)
  if (cached && inputs.length === cached.inputs.length && inputs.every((input, i) => input === cached.inputs[i])) return cached.markdown

  const unsavedNode = readUnsavedNode(active)
  if (!unsavedNode) {
    draftExports.delete(r)
    return r.getValue(markdown$)
  }
  const markdown = rootState.read(() => trimMarkdown(exportMarkdownFromLexical({ root: $getRoot(), ...options, unsavedNode })))
  draftExports.set(r, { inputs, markdown })
  return markdown
}

/**
 * Sets a new markdown value for the editor, replacing the current one.
 * @group Core
 */
export const setMarkdown$ = Signal<string>((r) => {
  let pending: { markdown: string } | null = null
  r.sub(r.pipe(setMarkdown$, withLatestFrom(rootEditor$, inFocus$)), ([theNewMarkdownValue, editor, inFocus]) => {
    if (r.getValue(viewMode$) !== 'rich-text') {
      if (theNewMarkdownValue !== r.getValue(markdownSourceEditorValue$)) {
        r.pub(markdownReplacement$)
        const wasMuted = r.getValue(muteChange$)
        r.pub(muteChange$, true)
        try {
          r.pub(markdownSourceEditorValue$, theNewMarkdownValue)
        } finally {
          r.pub(muteChange$, wasMuted)
        }
      }
      return
    }
    // The saved value can be an explicit revert of a nested draft. A pending replacement takes precedence until it commits.
    if (!editor || trimMarkdown(theNewMarkdownValue) === trimMarkdown(pending?.markdown ?? getCurrentMarkdown(r))) return
    const request = { markdown: theNewMarkdownValue }
    pending = request
    r.pub(markdownReplacement$)
    r.pub(muteChange$, true)
    editor.update(
      () => {
        $setCompositionKey(null)
        $getRoot().clear()
        tryImportingMarkdown(r, $getRoot(), theNewMarkdownValue)

        if (!inFocus || r.getValue(activeEditor$) !== editor) {
          $setSelection(null)
        } else {
          editor.focus()
        }
      },
      {
        // The replacement exemption must not apply to a later edit in the same tick.
        discrete: r.getValue(maxLength$) !== Infinity ? true : undefined,
        tag: SET_MARKDOWN_TAG,
        onUpdate: () => {
          if (pending !== request) return
          pending = null
          // A batched replacement can restore the saved value without publishing markdown$ again.
          r.pub(markdownForChange$, r.getValue(markdown$))
          r.pub(muteChange$, false)
          // A clear can be followed by another setMarkdown in the same batch.
          if (trimMarkdown(theNewMarkdownValue) !== '') return
          if (!inFocus || r.getValue(activeEditor$) !== editor) {
            // A removed nested editor can still publish its old selection before it unmounts.
            r.pubIn({ [activeEditor$]: editor, [currentFormat$]: 0 })
            return
          }
          editor.update(() => {
            const selection = $getSelection()
            if (!$isRangeSelection(selection) || $getRoot().getTextContentSize() > 0) return
            selection.setFormat(0)
            selection.setStyle('')
          })
        }
      }
    )
  })
})

/** @internal */
export const insertMarkdownHandler$ = Cell<((markdown: string) => boolean) | null>(null)

/**
 * Inserts new markdown value into the current cursor position of the active editor.
 * @group Core
 */
export const insertMarkdown$ = Signal<string>((r) => {
  r.sub(r.pipe(insertMarkdown$, withLatestFrom(activeEditor$, inFocus$)), ([markdownToInsert, editor, inFocus]) => {
    if (r.getValue(insertMarkdownHandler$)?.(markdownToInsert)) return
    editor?.update(() => {
      const selection = $getSelection()
      if (selection !== null) {
        const importPoint = {
          children: [] as LexicalNode[],
          append(node: LexicalNode) {
            this.children.push(node)
          },
          getType() {
            return selection.getNodes()[0].getType()
          }
        }

        if (!tryImportingMarkdown(r, importPoint, markdownToInsert, 'insert')) return
        $insertNodes(importPoint.children)
      }

      if (!inFocus) {
        $setSelection(null)
      } else {
        editor.focus()
      }
    })
  })
})

function rebind() {
  return scan((teardowns, [subs, activeEditorValue]: [EditorSubscription[], LexicalEditor | null]) => {
    teardowns.forEach((teardown) => {
      if (!teardown) {
        throw new Error('You have a subscription that does not return a teardown')
      }
      teardown()
    })
    return activeEditorValue ? subs.map((s) => s(activeEditorValue)) : []
  }, [] as Teardowns)
}

export const contentEditableWrapperElement$ = Cell<HTMLDivElement | null>(null)

/** @internal */
export const activeEditorSubscriptions$ = Cell<EditorSubscription[]>([], (r) => {
  r.pipe(r.combine(activeEditorSubscriptions$, subscriptionEditor$), rebind())
})

/** @internal */
export const rootEditorSubscriptions$ = Cell<EditorSubscription[]>([], (r) => {
  r.pipe(r.combine(rootEditorSubscriptions$, rootEditor$), rebind())
})

/**
 * The currently focused editor
 * @group Core
 */
export const editorInFocus$ = Cell<EditorInFocus | null>(null, noop, (prev, next) => {
  return Boolean(prev && next && prev.editorRef === next.editorRef && prev.rootNode === next.rootNode)
})

/**
 * Emits when the editor loses focus
 * @group Core
 */
export const onBlur$ = Signal<FocusEvent>()

/**
 * A callback that returns the icon component for the given name.
 * @group Core
 */
export const iconComponentFor$ = Cell<(name: IconKey) => React.ReactNode>((name: IconKey) => {
  throw new Error(`No icon component for ${name}`)
})

/** @internal */
export function Appender<T>(cell$: NodeRef<T[]>, init?: (r: Realm, sig$: NodeRef<T | T[]>) => void) {
  return Signal<T | T[]>((r, sig$) => {
    r.changeWith(cell$, sig$, (values, newValue) => {
      if (!Array.isArray(newValue)) {
        newValue = [newValue]
      }
      let result = values

      for (const v of newValue) {
        if (!values.includes(v)) {
          if (result === values) {
            result = values.slice()
          }
          result.push(v)
        }
      }
      return result
    })
    init?.(r, sig$)
  })
}

/**
 * An input signal that lets you register a new {@link EditorSubscription} for the root editor.
 * @example
 * ```tsx
 * realm.pub(createRootEditorSubscription$, (theEditor) => {
 *  return theEditor.registerUpdateListener(() => { ... })
 *  // or a command
 *  // return theEditor.registerCommand('my-command', () => { ... })
 * })
 * ```
 * @group Core
 */
export const createRootEditorSubscription$ = Appender(rootEditorSubscriptions$, (r, sig$) => {
  r.pub(sig$, [
    (rootEditor) => registerEditorFocus(r, rootEditor),
    // Export handler
    (rootEditor) => {
      return rootEditor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
        // Preedit text may temporarily exceed the limit before the IME commits.
        if (rootEditor.isComposing() && r.getValue(maxLength$) !== Infinity) return
        const err = r.getValue(markdownProcessingError$)
        if (err !== null) {
          return
        }
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) {
          return
        }

        let theNewMarkdownValue!: string

        // Moving focus to the root can commit a nested draft during DOM selection sync.
        rootEditor.getEditorState().read(() => {
          const lastChild = $getRoot().getLastChild()
          if (lastChild instanceof DecoratorNode) {
            rootEditor.update(
              () => {
                $getRoot().append($createParagraphNode())
              },
              // With a history step of its own, each undo would add the paragraph again and never get past the block.
              { discrete: true, tag: HISTORY_MERGE_TAG }
            )
          }
          theNewMarkdownValue = exportMarkdownFromLexical({ root: $getRoot(), ...exportOptions(r) })
        })

        r.pub(markdown$, trimMarkdown(theNewMarkdownValue))
        r.pub(initialMarkdownNormalize$, false)
      })
    }

    /*
    // Fixes select all when frontmatter is present
    (rootEditor) => {
      return rootEditor.registerCommand<KeyboardEvent>(
        KEY_DOWN_COMMAND,
        (event) => {
          const { keyCode, ctrlKey, metaKey } = event
          if (keyCode === 65 && controlOrMeta(metaKey, ctrlKey)) {
            let shouldOverride = false

            rootEditor.getEditorState().read(() => {
              shouldOverride = $isDecoratorNode($getRoot().getFirstChild()) || $isDecoratorNode($getRoot().getLastChild())
            })

            // oxlint-disable-next-line typescript/no-unnecessary-condition
            if (shouldOverride) {
              event.preventDefault()
              event.stopImmediatePropagation()
              rootEditor.update(() => {
                const rootElement = rootEditor.getRootElement() as HTMLDivElement
                window.getSelection()?.selectAllChildren(rootElement)
                rootElement.focus({
                  preventScroll: true
                })
              })
              return true
            }
          }

          return false
        },
        COMMAND_PRIORITY_CRITICAL
      )
    }*/
  ])
})

/**
 * An input signal that lets you register a new {@link EditorSubscription} for the active editor.
 * The subscriptions are automatically cleaned up and re-bound when the active editor changes.
 * @example
 * ```tsx
 * realm.pub(createActiveEditorSubscription$, (theEditor) => {
 *  return theEditor.registerUpdateListener(() => { ... })
 *  // or a command
 *  // return theEditor.registerCommand('my-command', () => { ... })
 * })
 * ```
 * @group Core
 */
export const createActiveEditorSubscription$ = Appender(activeEditorSubscriptions$, (r, sig$) => {
  r.pub(sig$, [
    (editor) => registerSelectionUpdates(r, editor),
    // Must run after the list handler. This one removes the selected text, so running it first would empty a fully
    // selected item, and Enter would then leave the list.
    (editor) => editor.registerCommand(INSERT_PARAGRAPH_COMMAND, $splitInlineHTMLAtSelection, COMMAND_PRIORITY_BEFORE_EDITOR),
    (editor) => {
      if (editor === r.getValue(rootEditor$)) return noop
      return editor.registerUpdateListener(({ dirtyElements, dirtyLeaves }) => {
        if (dirtyElements.size === 0 && dirtyLeaves.size === 0) return
        if (!r.getValue(hasChangeHandler$) || r.getValue(activeEditor$) !== editor || r.getValue(viewMode$) !== 'rich-text') return
        // Saving the draft into the parent on every edit would add Undo steps and interrupt typing.
        r.pub(markdownForChange$, getCurrentMarkdown(r))
      })
    },
    (editor) => {
      return editor.registerCommand(
        BLUR_COMMAND,
        (payload) => {
          const theRootEditor = r.getValue(rootEditor$)
          if (theRootEditor) {
            const movingOutside = !isDOMNode(payload.relatedTarget) || !theRootEditor.getRootElement()?.contains(payload.relatedTarget)
            if (movingOutside) {
              r.pubIn({
                [inFocus$]: false,
                [onBlur$]: payload
              })
            }
          }
          return false
        },
        COMMAND_PRIORITY_CRITICAL
      )
    }
  ])
})

// Splitting one of these gives two partial tables, lists or figures, or a second <summary>, so Enter keeps them whole.
const UNSPLITTABLE_HTML_TAGS = new Set([
  'table',
  'caption',
  'colgroup',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'ul',
  'ol',
  'dl',
  'details',
  'summary',
  'figure',
  'figcaption',
  'fieldset',
  'legend',
  'ruby'
])

// Lexical splits an inline element on Enter only if its insertNewAfter returns the second half. With that method on
// GenericHTMLNode, Shift+Enter and pasting formatted text would split the element too, so it is split here, before
// Lexical splits the block.
function $splitInlineHTMLAtSelection(): boolean {
  let selection = $getSelection()
  if ($isRangeSelection(selection) && !selection.isCollapsed()) {
    selection.removeText()
    selection = $getSelection()
  }
  if (!$isRangeSelection(selection)) return false
  let caret: PointCaret<'next'> | null = $caretFromPoint(selection.anchor, 'next')
  while (caret !== null && $isInsideSplittableHTML(caret.getParentAtCaret())) {
    caret = $splitAtPointCaretNext(caret, { $copyElementNode: $copyWithoutId, $shouldSplit: () => false })
    if (caret !== null) $setSelectionFromCaretRange($getCollapsedCaretRange(caret))
  }
  return false
}

function $isInsideSplittableHTML(node: ElementNode | null): boolean {
  if (node === null) return false
  const inlineElements = [node, ...node.getParents()].filter($isGenericHTMLNode).filter((element) => element.isInline())
  return inlineElements.length > 0 && !inlineElements.some((element) => UNSPLITTABLE_HTML_TAGS.has(element.getTag()))
}

function $copyWithoutId(node: ElementNode): ElementNode {
  const copy = $copyNode(node)
  if ($isGenericHTMLNode(copy)) {
    copy.updateAttributes(copy.getAttributes().filter((attribute) => attribute.type !== 'mdxJsxAttribute' || attribute.name !== 'id'))
  }
  return copy
}

function tryImportingMarkdown(r: Realm, node: ImportPoint, markdownValue: string, mode: 'replace' | 'insert' = 'replace') {
  try {
    ////////////////////////
    // Import initial value
    ////////////////////////
    importMarkdownToLexical({
      root: node,
      visitors: r.getValue(importVisitors$),
      mdastExtensions: r.getValue(mdastExtensions$),
      markdown: markdownValue,
      syntaxExtensions: r.getValue(syntaxExtensions$),
      jsxComponentDescriptors: r.getValue(jsxComponentDescriptors$),
      jsxKindMismatchPolicy: r.getValue(jsxKindMismatchPolicy$),
      directiveDescriptors: r.getValue(directiveDescriptors$),
      codeBlockEditorDescriptors: r.getValue(codeBlockEditorDescriptors$),
      defaultCodeBlockLanguage: r.getValue(defaultCodeBlockLanguage$)
    })
    if (mode === 'replace') r.pub(markdownProcessingError$, null)
    return true
  } catch (e) {
    if (e instanceof MarkdownParseError || e instanceof UnrecognizedMarkdownConstructError || e instanceof JsxKindMismatchError) {
      const error = { error: e.message, source: markdownValue }
      if (mode === 'insert') {
        // A rejected snippet leaves the current document valid and editable.
        r.pub(markdownErrorSignal$, error)
      } else {
        r.pubIn({ [markdown$]: markdownValue, [markdownProcessingError$]: error })
      }
      return false
    } else {
      throw e
    }
  }
}

/** @internal */
export const composerChildren$ = Cell<React.ComponentType[]>([])

/**
 * Lets you add React components to the {@link https://lexical.dev/docs/react/plugins | Lexical Composer} element.
 * @group Core
 */
export const addComposerChild$ = Appender(composerChildren$)

/** @internal */
export const topAreaChildren$ = Cell<React.ComponentType[]>([])

/**
 * Lets you add React components on top of the editor (like the toolbar).
 * @group Core
 */
export const addTopAreaChild$ = Appender(topAreaChildren$)

/** @internal */
export const bottomAreaChildren$ = Cell<React.ComponentType[]>([])

/**
 * Lets you add React components below the editor.
 * @group Core
 */
export const addBottomAreaChild$ = Appender(bottomAreaChildren$)

/** @internal */
export const editorWrappers$ = Cell<React.ComponentType<{ children: React.ReactNode }>[]>([])

/**
 * Lets you add React components as wrappers around the editor.
 * @group Core
 */
export const addEditorWrapper$ = Appender(editorWrappers$)

/**
 * React components registered inside each nested editor's standard Lexical composer context. Useful for Lexical plugins wrapped as React components.
 * @group Core
 */
export const nestedEditorChildren$ = Cell<React.ComponentType[]>([])

/**
 * Lets you add React components as children of any registered nested editor (useful for Lexical plugins).
 * @group Core
 */
export const addNestedEditorChild$ = Appender(nestedEditorChildren$)

/**
 * React Components registered to be rendered inside table cell editors. Use this instead of {@link addNestedEditorChild$} for components that should only appear in table cells.
 * Plugins that should not be active in table cells (e.g. lists) should not register here.
 * @group Core
 */
export const tableCellEditorChildren$ = Cell<React.ComponentType[]>([])

/**
 * Lets you add React components as children of table cell editors.
 * @group Core
 */
export const addTableCellEditorChild$ = Appender(tableCellEditorChildren$)

/**
 * Whether the currently active editor is inside a table cell.
 * @group Core
 */
export const editorInTable$ = Cell<boolean>(false, (r) => {
  r.link(
    r.pipe(
      activeEditor$,
      map((editor) => ['td', 'th'].includes(editor?.getRootElement()?.parentNode?.nodeName.toLowerCase() ?? ''))
    ),
    editorInTable$
  )
})

/**
 * The root editor's Lexical history state, also used by nested editors with shared history.
 * Plugins can read the undo and redo stacks from this object. Stack changes do not republish the cell.
 * @group Core
 */
export const historyState$ = Cell(createEmptyHistoryState())

/**
 * Holds the selected heading, paragraph or quote type, or an empty string for other blocks.
 * @group Core
 */
export const currentBlockType$ = Cell<BlockType>('')

/**
 * Allows you to change the block type of the current selection.
 * @group Core
 */
export const applyBlockType$ = Signal<BlockType>()

/**
 * Converts the current selection to a node created by the published factory.
 * @group Core
 */
export const convertSelectionToNode$ = Signal<() => ElementNode>((r) => {
  r.sub(r.pipe(convertSelectionToNode$, withLatestFrom(activeEditor$)), ([factory, theEditor]) => {
    runWithSelection(theEditor, (editor) => {
      editor.update(() => {
        const selection = $getSelection()
        if ($isRangeSelection(selection)) {
          $setBlocksType(selection, factory)
          setTimeout(() => {
            editor.focus()
          })
        }
      })
    })
  })
})

/**
 * Inserts a decorator node at the current selection.
 *
 * Block-level decorator nodes are normally hoisted to the nearest root, but doing that from within a list
 * item tears the node out of the list and splits the list in two, which breaks the list numbering.
 * When the selection sits inside a list item, the node is inserted into that list item instead.
 * @internal
 */
export function $insertDecoratorNodeAtSelection(node: DecoratorNode<unknown>): void {
  if (node.isInline()) {
    $insertNodes([node])
    if ($isRootOrShadowRoot(node.getParentOrThrow())) {
      $wrapNodeInElement(node, $createParagraphNode).selectEnd()
    }
    return
  }

  const selection = $getSelection()
  if ($isRangeSelection(selection)) {
    const listItem = $findMatchingParent(selection.focus.getNode(), $isListItemNode)
    if ($isListItemNode(listItem)) {
      // Split the text and any inline elements (such as links) at the caret, but stop at the list item
      // rather than the root, the way $insertNodeToNearestRoot would.
      let caret: PointCaret<'next'> | null = $caretFromPoint(selection.focus, 'next')
      while (caret !== null && ($isTextPointCaret(caret) || !listItem.is(caret.getParentAtCaret()))) {
        caret = $splitAtPointCaretNext(caret)
      }
      if (caret !== null) {
        caret.insert(node)
        return
      }
    }
  }

  $insertNodeToNearestRoot(node)
}

/**
 * Inserts a decorator node (constructed by the published factory) at the current selection.
 * @group Core
 */
export const insertDecoratorNode$ = Signal<() => DecoratorNode<unknown>>((r) => {
  r.sub(r.pipe(insertDecoratorNode$, withLatestFrom(activeEditor$)), ([nodeFactory, theEditor]) => {
    theEditor?.focus(
      () => {
        theEditor.getEditorState().read(() => {
          const selection = $getSelection()
          if ($isRangeSelection(selection)) {
            theEditor.update(() => {
              const node = nodeFactory()
              $insertDecoratorNodeAtSelection(node)
              $onUpdate(() => {
                const stillFocused = captureFocus(theEditor)
                setTimeout(() => {
                  if (!stillFocused()) return
                  const latest = theEditor.getEditorState().read(() => $getNodeByKey(node.getKey()))
                  if (latest && 'select' in latest && typeof latest.select === 'function') {
                    // oxlint-disable-next-line typescript/no-unsafe-call
                    latest.select()
                  }
                })
              })
            })

            setTimeout(() => {
              theEditor.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
            })
          }
        })
      },
      { defaultSelection: 'rootEnd' }
    )
  })
})

/**
 * The possible view modes of the editor when using the {@link diffSourcePlugin}.
 * @group Diff/Source
 */
export type ViewMode = 'rich-text' | 'source' | 'diff'

function currentNextViewMode() {
  return scan(
    (prev, next: ViewMode) => {
      return {
        current: prev.next,
        next
      }
    },
    { current: 'rich-text' as ViewMode, next: 'rich-text' as ViewMode }
  )
}

/**
 * The current view mode of the editor when using the {@link diffSourcePlugin}.
 * @group Diff/Source
 */
export const viewMode$ = Cell<ViewMode>('rich-text', (r) => {
  r.sub(
    r.pipe(viewMode$, currentNextViewMode(), withLatestFrom(markdownSourceEditorValue$)),
    ([{ current, next }, markdownSourceFromEditor]) => {
      if ((current === 'source' || current === 'diff') && next === 'rich-text') {
        r.pub(setMarkdown$, markdownSourceFromEditor)
      }
    }
  )

  r.sub(
    r.pipe(
      viewMode$,
      currentNextViewMode(),
      filter((mode) => mode.current === 'rich-text'),
      withLatestFrom(activeEditor$)
    ),
    ([, editor]) => {
      editor?.dispatchCommand(NESTED_EDITOR_UPDATED_COMMAND, undefined)
    }
  )
})

/**
 * The current value of the source/diff editors.
 * @group Diff/Source
 */
export const markdownSourceEditorValue$ = Cell(
  '',
  (r) => {
    r.link(markdown$, markdownSourceEditorValue$)
    r.link(markdownSourceEditorValue$, markdownSignal$)
  },
  true
)

/**
 * The names of the plugins that are currently active.
 * @group Core
 */
export const activePlugins$ = Cell<string[]>([])

/**
 * Add a plugin name to the list of active plugins.
 * @group Core
 */
export const addActivePlugin$ = Appender(activePlugins$)

export type Translation = (key: string, defaultValue: string, interpolations?: Record<string, any>) => string

export const translation$ = Cell<Translation>(() => {
  throw new Error('No translation function provided')
})

export const lexicalTheme$ = Cell<EditorThemeClasses>(lexicalTheme)

/** @internal */
export const corePlugin = realmPlugin<{
  initialMarkdown: string
  contentEditableClassName: string
  spellCheck: boolean
  placeholder?: React.ReactNode
  autoFocus: boolean | { defaultSelection?: 'rootStart' | 'rootEnd'; preventScroll?: boolean | undefined }
  onChange: (markdown: string, initialMarkdownNormalize: boolean) => void
  onBlur?: (e: FocusEvent) => void
  onError?: (payload: { error: string; source: string }) => void
  toMarkdownOptions: NonNullable<LexicalConvertOptions['toMarkdownOptions']>
  readOnly: boolean
  iconComponentFor: (name: IconKey) => React.ReactElement
  suppressHtmlProcessing?: boolean
  allowedUnsafeHtmlTags?: UnsafeHTMLTag[]
  translation: Translation
  trim?: boolean
  lexicalTheme?: EditorThemeClasses
  editorState?: EditorState | null | undefined
  suppressSharedHistory?: boolean
  additionalLexicalNodes?: AdditionalLexicalNode[]
  lexicalEditorNamespace?: string
}>({
  init(r, params) {
    const initialMarkdown = params?.initialMarkdown ?? ''

    r.register(createRootEditorSubscription$)
    r.register(createActiveEditorSubscription$)
    r.register(markdownForChange$)
    r.sub(activeEditor$, () => {
      draftExports.delete(r)
    })
    r.register(markdownSourceEditorValue$)
    r.pubIn({
      [initialMarkdown$]: params?.trim ? trimMarkdown(initialMarkdown) : initialMarkdown,
      [iconComponentFor$]: params?.iconComponentFor,
      [addImportVisitor$]: [MdastRootVisitor, MdastParagraphVisitor, MdastTextVisitor, MdastBreakVisitor, ...formattingVisitors],
      [addLexicalNode$]: [ParagraphNode, TextNode, GenericHTMLNode],
      [addExportVisitor$]: [
        LexicalRootVisitor,
        LexicalParagraphVisitor,
        LexicalTextVisitor,
        LexicalLinebreakVisitor,
        LexicalGenericHTMLVisitor
      ],

      [hasChangeHandler$]: params?.onChange !== noop,
      [contentEditableClassName$]: params?.contentEditableClassName,
      [spellCheck$]: params?.spellCheck,
      [toMarkdownOptions$]: params?.toMarkdownOptions,
      [autoFocus$]: params?.autoFocus,
      [placeholder$]: params?.placeholder,
      [readOnly$]: params?.readOnly,
      [translation$]: params?.translation,
      [historyState$]: createEmptyHistoryState(),
      [addMdastExtension$]: [gfmStrikethroughFromMarkdown(), highlightMarkFromMarkdown],
      [addSyntaxExtension$]: [gfmStrikethrough(), highlightMark()],
      [addToMarkdownExtension$]: [mdxJsxToMarkdown(), gfmStrikethroughToMarkdown(), highlightMarkToMarkdown],
      [lexicalTheme$]: params?.lexicalTheme ?? lexicalTheme
    })

    r.singletonSub(markdownErrorSignal$, params?.onError)
    r.singletonSub(mutableMarkdownSignal$, (value) => {
      params?.onChange(value, r.getValue(initialMarkdownNormalize$))
    })
    r.singletonSub(onBlur$, params?.onBlur)

    // Use the JSX extension to parse HTML
    if (!params?.suppressHtmlProcessing) {
      r.pubIn({
        [addMdastExtension$]: [mdxJsxFromMarkdown(), commentFromMarkdown({ ast: false })],
        [addSyntaxExtension$]: [mdxJsx(), mdxMd(), comment],
        [addImportVisitor$]: MdastHTMLVisitor
      })
    }
    // Plugins can replace how plain paragraphs are parsed or counted.
    if (!params?.additionalLexicalNodes?.length) {
      const coreImports = new Set<object>([
        ...r.getValue(importVisitors$),
        ...r.getValue(usedLexicalNodes$),
        ...r.getValue(syntaxExtensions$),
        ...r.getValue(mdastExtensions$)
      ])
      const known = (item: object) => coreImports.has(item) || isProseImport(item)
      r.pub(canEstimateTextLength$, (markdown) => {
        const visitors = r.getValue(importVisitors$)
        return (
          // A partial directive name may not match any descriptor yet.
          (!/:[a-z]/i.test(markdown) || !r.getValue(activePlugins$).includes('directives')) &&
          (!/(?:^|\s)(?:[-+*]|\d{1,9}[.)])(?:\s|$)/m.test(markdown) || visitors.some((visitor) => visitor.testNode === 'list')) &&
          (!markdown.includes('>') || visitors.some((visitor) => visitor.testNode === 'blockquote')) &&
          (!/^ {0,3}(?:#|[=-]+[ \t]*$)/m.test(markdown) || visitors.some((visitor) => visitor.testNode === 'heading')) &&
          (!/^ {0,3}(?:[-*_][ \t]*){3,}$/m.test(markdown) || visitors.some((visitor) => visitor.testNode === 'thematicBreak')) &&
          (!/```|~~~|^(?: {4}|\t)/m.test(markdown) || r.getValue(codeBlockEditorDescriptors$).length > 0) &&
          (!markdown.includes('](') || visitors.some((visitor) => visitor.testNode === 'link')) &&
          (!markdown.includes('![') || visitors.some((visitor) => visitor.testNode === 'image')) &&
          (!markdown.includes('|') || visitors.some((visitor) => visitor.testNode === 'table')) &&
          visitors.every(known) &&
          r.getValue(usedLexicalNodes$).every(known) &&
          r.getValue(syntaxExtensions$).every(known) &&
          r.getValue(mdastExtensions$).every(known)
        )
      })
    }
  },

  postInit(r, params) {
    const nodes = [...r.getValue(usedLexicalNodes$), ...(params?.additionalLexicalNodes ?? [])]
    r.pub(rootEditorNodes$, nodes)
    const newEditor = createExtensionEditor({
      name: '@mdxeditor/root',
      editable: params?.readOnly !== true,
      namespace: params?.lexicalEditorNamespace ?? 'MDXEditor',
      nodes,
      theme: r.getValue(lexicalTheme$),
      historyMode: params?.suppressSharedHistory ? 'none' : 'root-shared',
      historyState: r.getValue(historyState$),
      initialEditorState:
        params?.editorState === null
          ? null
          : () => {
              const markdown = trimMarkdown(params?.initialMarkdown ?? '')
              tryImportingMarkdown(r, $getRoot(), markdown)
            }
    })
    registerAllowedUnsafeHtmlTags(newEditor, params?.allowedUnsafeHtmlTags ?? [])

    registerRealmCleanup(r, () => {
      newEditor.dispose()
    })

    const autoFocusValue = params?.autoFocus
    if (params?.editorState !== null && autoFocusValue) {
      const autoFocusTimer = setTimeout(() => {
        newEditor.focus(noop, {
          defaultSelection: autoFocusValue === true ? 'rootStart' : (autoFocusValue.defaultSelection ?? 'rootStart')
        })
      })
      registerRealmCleanup(r, () => {
        clearTimeout(autoFocusTimer)
      })
    }

    r.pub(rootEditor$, newEditor)
    r.pub(activeEditor$, newEditor)
  },

  update(realm, params) {
    realm.pubIn({
      [hasChangeHandler$]: params?.onChange !== noop,
      [contentEditableClassName$]: params?.contentEditableClassName,
      [spellCheck$]: params?.spellCheck,
      [toMarkdownOptions$]: params?.toMarkdownOptions,
      [autoFocus$]: params?.autoFocus,
      [placeholder$]: params?.placeholder,
      [readOnly$]: params?.readOnly
    })

    realm.singletonSub(mutableMarkdownSignal$, (value) => {
      params?.onChange(value, realm.getValue(initialMarkdownNormalize$))
    })
    realm.singletonSub(onBlur$, params?.onBlur)
    realm.singletonSub(markdownErrorSignal$, params?.onError)
  }
})

export function useTranslation() {
  return useCellValue(translation$)
}
