import { renderPluginChildren } from './plugins/core/renderPluginChildren'
import { type Realm, useCellValue, useCellValues, usePublisher, useRealm } from '@mdxeditor/gurx'
import React, { JSX } from 'react'
import {
  activeEditor$,
  AdditionalLexicalNode,
  bottomAreaChildren$,
  composerChildren$,
  contentEditableClassName$,
  contentEditableRef$,
  corePlugin,
  editorDirection$,
  editorRootElementRef$,
  editorWrappers$,
  exportVisitors$,
  insertMarkdown$,
  jsxComponentDescriptors$,
  jsxIsAvailable$,
  markdownSourceEditorValue$,
  placeholder$,
  rootEditor$,
  contentEditableWrapperElement$,
  setMarkdown$,
  spellCheck$,
  toMarkdownExtensions$,
  toMarkdownOptions$,
  topAreaChildren$,
  Translation,
  UnsafeHTMLTag,
  useTranslation,
  viewMode$,
  editorWrapperElementRef$,
  getCurrentMarkdown
} from './plugins/core'
import { focusEditor } from './plugins/core/focusEditor'
import { RealmPlugin, RealmWithPlugins } from './RealmWithPlugins'

import { LexicalExtensionEditorComposer } from '@lexical/react/LexicalExtensionEditorComposer'
import { ContentEditable } from '@lexical/react/LexicalContentEditable'
import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary'
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin'
import classNames from 'classnames'
import { EditorState, EditorThemeClasses, LexicalEditor, LexicalEditorWithDispose } from 'lexical'
import { defaultSvgIcons, IconKey } from './defaultSvgIcons'
import { ToMarkdownOptions } from './exportMarkdownFromLexical'
import styles from './styles/ui.module.css'
import { trimMarkdown } from '@/utils/trimMarkdown'
import { noop } from './utils/fp'
import { getSelectionAsMarkdown } from './utils/lexicalHelpers'

function hasElement(ref: React.RefObject<HTMLDivElement | null>): ref is React.RefObject<HTMLDivElement> {
  return ref.current !== null
}

function hasDispose(editor: LexicalEditor): editor is LexicalEditorWithDispose {
  return 'dispose' in editor && typeof editor.dispose === 'function'
}

const LexicalProvider: React.FC<{
  children: JSX.Element | string | (JSX.Element | string)[]
}> = ({ children }) => {
  const rootEditor = useCellValue(rootEditor$)
  if (!rootEditor || !hasDispose(rootEditor)) throw new Error('Expected an initialized Lexical extension editor')
  return <LexicalExtensionEditorComposer initialEditor={rootEditor}>{children}</LexicalExtensionEditorComposer>
}

const RichTextEditor: React.FC = () => {
  const t = useTranslation()
  const setContentEditableRef = usePublisher(contentEditableRef$)
  const setEditorRootWrapperElement = usePublisher(contentEditableWrapperElement$)
  const onRef = (el: HTMLDivElement | null) => {
    setEditorRootWrapperElement(el)
    setContentEditableRef(el ? ({ current: el } as React.RefObject<HTMLDivElement>) : null)
  }

  const [contentEditableClassName, spellCheck, composerChildren, topAreaChildren, editorWrappers, placeholder, bottomAreaChildren] =
    useCellValues(
      contentEditableClassName$,
      spellCheck$,
      composerChildren$,
      topAreaChildren$,
      editorWrappers$,
      placeholder$,
      bottomAreaChildren$
    )
  return (
    <>
      {renderPluginChildren(topAreaChildren)}
      <RenderRecursiveWrappers wrappers={editorWrappers}>
        <div className={classNames(styles.rootContentEditableWrapper, 'mdxeditor-root-contenteditable')}>
          <RichTextPlugin
            contentEditable={
              <div ref={onRef} className="mdxeditor-contenteditable-wrapper">
                <ContentEditable
                  className={classNames(styles.contentEditable, contentEditableClassName)}
                  ariaLabel={t('contentArea.editableMarkdown', 'editable markdown')}
                  spellCheck={spellCheck}
                />
              </div>
            }
            placeholder={
              <div className={classNames(styles.contentEditable, styles.placeholder, contentEditableClassName)}>
                <p>{placeholder}</p>
              </div>
            }
            ErrorBoundary={LexicalErrorBoundary}
          />
        </div>
      </RenderRecursiveWrappers>
      {renderPluginChildren(composerChildren)}
      {renderPluginChildren(bottomAreaChildren)}
    </>
  )
}

const DEFAULT_MARKDOWN_OPTIONS: ToMarkdownOptions = {
  listItemIndent: 'one'
}

const defaultIconComponentFor = (name: IconKey) => {
  return defaultSvgIcons[name]
}

function defaultTranslation(key: string, defaultValue: string, interpolations = {}) {
  let value = defaultValue
  for (const [k, v] of Object.entries(interpolations)) {
    value = value.replaceAll(`{{${k}}}`, String(v))
  }
  return value
}

/**
 * The interface for the {@link MDXEditor} object reference.
 *
 * @example
 * ```tsx
 *  const mdxEditorRef = React.useRef<MDXEditorMethods>(null)
 *  <MDXEditor ref={mdxEditorRef} />
 * ```
 * @group MDXEditor
 */
export interface MDXEditorMethods {
  /**
   * Gets the current markdown value, including text the user is still typing in a table cell or another nested editor.
   * While a nested editor has focus, typing and insertions can stay local until the user leaves or switches views.
   * `onChange` reports these edits as they happen, without saving them to the parent editor.
   */
  getMarkdown: () => string

  /**
   * Updates the markdown value of the editor.
   * In rich-text mode, passing the current `getMarkdown()` result preserves a nested draft. Passing an earlier saved value
   * discards the draft. If several calls are pending, the last value wins.
   */
  setMarkdown: (value: string) => void

  /**
   * Inserts markdown at the current cursor position. Use the focus if necessary.
   */
  insertMarkdown: (value: string) => void

  /**
   * Sets focus on input
   */
  focus: (
    callbackFn?: () => void,
    opts?: {
      defaultSelection?: 'rootStart' | 'rootEnd'
      preventScroll?: boolean
    }
  ) => void

  /**
   * gets the underlying Lexical contentEditable HTML content
   */
  getContentEditableHTML: () => string

  /**
   * Gets the markdown representation of the active root or nested editor selection
   * using the editor's configured visitors and serialization options.
   * Returns an empty string if there is no selection, if selection is collapsed, or if editor is in source/diff mode.
   */
  getSelectionMarkdown: () => string
}

const RenderRecursiveWrappers: React.FC<{
  wrappers: React.ComponentType<{ children: React.ReactNode }>[]
  children: React.ReactNode
}> = ({ wrappers, children }) => {
  if (wrappers.length === 0) {
    return <>{children}</>
  }
  const Wrapper = wrappers[0]
  return (
    <Wrapper>
      <RenderRecursiveWrappers wrappers={wrappers.slice(1)}>{children}</RenderRecursiveWrappers>
    </Wrapper>
  )
}

// The direction of an element: its computed `direction`, or the `dir` attribute of the nearest ancestor when CSS gives none.
function getElementDirection(element: HTMLElement): 'ltr' | 'rtl' {
  const computed = window.getComputedStyle(element).direction
  if (computed === 'ltr' || computed === 'rtl') {
    return computed
  }
  return element.closest('[dir]')?.getAttribute('dir') === 'rtl' ? 'rtl' : 'ltr'
}

const EditorRootElement: React.FC<{
  children: React.ReactNode
  className?: string
  overlayContainer?: HTMLElement | null
}> = ({ children, className, overlayContainer }) => {
  const editorRootElementRef = React.useRef<HTMLDivElement | null>(null)
  const wrapperElementRef = React.useRef<HTMLDivElement | null>(null)
  const setEditorRootElementRef = usePublisher(editorRootElementRef$)
  const setEditorWrapperElementRef = usePublisher(editorWrapperElementRef$)
  const setEditorDirection = usePublisher(editorDirection$)

  // Follow the direction the host gives the editor (for example a <div dir="rtl">), so that toolbar, dropdowns and
  // dialogs, which are portaled out of the wrapper, use the same direction. Re-read when an ancestor's `dir` changes.
  React.useLayoutEffect(() => {
    const wrapper = wrapperElementRef.current
    if (!wrapper) {
      return undefined
    }
    const syncDirection = () => {
      const direction = getElementDirection(wrapper)
      setEditorDirection(direction)
      if (editorRootElementRef.current) {
        editorRootElementRef.current.dir = direction
      }
    }
    syncDirection()
    const observer = new MutationObserver(syncDirection)
    for (let element: HTMLElement | null = wrapper; element; element = element.parentElement) {
      observer.observe(element, { attributes: true, attributeFilter: ['dir', 'class', 'style'] })
    }
    return () => {
      observer.disconnect()
    }
  }, [setEditorDirection])

  React.useEffect(() => {
    const popupContainer = document.createElement('div')
    if (wrapperElementRef.current) {
      popupContainer.dir = getElementDirection(wrapperElementRef.current)
    }
    const container = overlayContainer ?? document.body
    container.appendChild(popupContainer)
    editorRootElementRef.current = popupContainer
    setEditorRootElementRef({ current: popupContainer })
    if (hasElement(wrapperElementRef)) setEditorWrapperElementRef(wrapperElementRef)
    return () => {
      popupContainer.remove()
    }
  }, [overlayContainer, setEditorRootElementRef, setEditorWrapperElementRef])

  // Replacing a portal on theme changes would discard open dialogs and their input.
  React.useEffect(() => {
    const popup = editorRootElementRef.current
    if (popup?.parentElement === (overlayContainer ?? document.body))
      popup.className = classNames('mdxeditor-popup-container', styles.editorRoot, styles.popupContainer, className)
  }, [className, overlayContainer])
  return (
    <div className={classNames('mdxeditor', styles.editorRoot, styles.editorWrapper, className)} ref={wrapperElementRef}>
      {children}
    </div>
  )
}

function createMethods(realm: Realm): MDXEditorMethods {
  return {
    getMarkdown: () => {
      const viewMode = realm.getValue(viewMode$)
      if (viewMode === 'source' || viewMode === 'diff') {
        return realm.getValue(markdownSourceEditorValue$)
      }

      return getCurrentMarkdown(realm)
    },
    setMarkdown: (markdown) => {
      realm.pub(setMarkdown$, markdown)
    },
    insertMarkdown: (markdown) => {
      realm.pub(insertMarkdown$, markdown)
    },
    focus: (
      callbackFn?: () => void,
      opts?: {
        defaultSelection?: 'rootStart' | 'rootEnd'
        preventScroll?: boolean
      }
    ) => {
      const editor = realm.getValue(rootEditor$)
      if (editor) focusEditor(editor, callbackFn, opts)
    },
    getContentEditableHTML: () => {
      return realm.getValue(contentEditableRef$)?.current.innerHTML ?? ''
    },
    getSelectionMarkdown: () => {
      const viewMode = realm.getValue(viewMode$)
      if (viewMode === 'source' || viewMode === 'diff') {
        return ''
      }

      const activeEditor = realm.getValue(activeEditor$)
      if (!activeEditor) {
        return ''
      }

      const visitors = realm.getValue(exportVisitors$)
      const toMarkdownExtensions = realm.getValue(toMarkdownExtensions$)
      const toMarkdownOptions = realm.getValue(toMarkdownOptions$)
      const jsxComponentDescriptors = realm.getValue(jsxComponentDescriptors$)
      const jsxIsAvailable = realm.getValue(jsxIsAvailable$)

      return getSelectionAsMarkdown(activeEditor, {
        visitors,
        toMarkdownExtensions,
        toMarkdownOptions,
        jsxComponentDescriptors,
        jsxIsAvailable
      })
    }
  }
}

const Methods: React.FC<{
  onReady: (methods: MDXEditorMethods) => void
  onDispose: (methods: MDXEditorMethods) => void
}> = ({ onReady, onDispose }) => {
  const realm = useRealm()
  const methods = React.useMemo(() => createMethods(realm), [realm])

  React.useLayoutEffect(() => {
    onReady(methods)
    return () => {
      onDispose(methods)
    }
  }, [methods, onDispose, onReady])
  return null
}

/**
 * The props for the {@link MDXEditor} React component.
 * @group MDXEditor
 */
export interface MDXEditorProps {
  /**
   * the CSS class to apply to the content editable element of the editor.
   * Use this to style the various content elements like lists and blockquotes.
   */
  contentEditableClassName?: string
  /**
   * Controls the spellCheck value for the content editable element of the editor.
   * Defaults to true, use false to disable spell checking.
   */
  spellCheck?: boolean
  /**
   * The markdown to edit. Notice that this is read only when the component is mounted.
   * To change the component content dynamically, use the `MDXEditorMethods.setMarkdown` method.
   */
  markdown: string
  /**
   * Triggered when the editor value changes. The callback is not throttled, you can use any throttling mechanism
   * if you intend to do auto-saving.
   * @param initialMarkdownNormalize - set to true if the change is triggered when the initial markdown is set. This can happen due to variety of reasons - for example, additional whitespace, bullet symbols different than the configured ones, etc.
   */
  onChange?: (markdown: string, initialMarkdownNormalize: boolean) => void
  /**
   * Triggered when the markdown parser encounters an error. The payload includes the invalid source and the error message.
   */
  onError?: (payload: { error: string; source: string }) => void
  /**
   * The markdown options used to generate the resulting markdown.
   * See {@link https://github.com/syntax-tree/mdast-util-to-markdown#options | the mdast-util-to-markdown docs} for the full list of options.
   */
  toMarkdownOptions?: ToMarkdownOptions
  /**
   * The plugins to use in the editor.
   */
  plugins?: RealmPlugin[]
  /**
   * The class name to apply to the root component element, including the toolbar and the popups. For styling the content editable area,  Use `contentEditableClassName` property.
   */
  className?: string
  /**
   * pass if you would like to have the editor automatically focused when mounted.
   */
  autoFocus?: boolean | { defaultSelection?: 'rootStart' | 'rootEnd'; preventScroll?: boolean }
  /**
   * Triggered when focus leaves the editor
   */
  onBlur?: (e: FocusEvent) => void
  /**
   * The placeholder contents, displayed when the editor is empty.
   */
  placeholder?: React.ReactNode
  /**
   * pass if you would like to have the editor in read-only mode.
   * Note: Don't use this mode to render content for consumption - render the markdown using a library of your choice instead.
   */
  readOnly?: boolean
  /**
   * Use this prop to customize the icons used across the editor. Pass a function that returns an icon (JSX) for a given icon key.
   */
  iconComponentFor?: (name: IconKey) => JSX.Element
  /**
   * Set to true if you want to suppress the processing of HTML tags.
   */
  suppressHtmlProcessing?: boolean
  /**
   * HTML tags from {@link UNSAFE_HTML_TAGS} that the editor should render. By default, the editor renders these tags
   * as a plain `div` or `span` placeholder, because they can run script, change the whole page, or take part in a form
   * of the host page. The markdown keeps them either way.
   * Add a tag here only if you trust every author of the markdown. The attribute, URL and inline style rules still apply.
   */
  allowedUnsafeHtmlTags?: UnsafeHTMLTag[]
  /**
   * Pass your own translation function if you want to localize the editor.
   */
  translation?: Translation
  /**
   * Whether to apply trim() to the initial markdown input (default: true)
   */
  trim?: boolean

  /**
   * A custom lexical theme to use for the editor.
   */
  lexicalTheme?: EditorThemeClasses

  /**
   * Optional container element to use for rendering editor popups.
   * Defaults to document.body.
   */
  overlayContainer?: HTMLElement | null
  /**
   * Certain collaboration plugins require that the history is disabled for the editor.
   */
  suppressSharedHistory?: boolean
  /**
   * The initial state of the lexical editor. Pass null to disable any initiation.
   */
  editorState?: EditorState | undefined | null

  /**
   * Additional lexical nodes to include in the editor.
   */
  additionalLexicalNodes?: AdditionalLexicalNode[]

  /**
   * The lexical editor namespace.
   */
  lexicalEditorNamespace?: string
}

/**
 * The MDXEditor React component.
 * @group MDXEditor
 */
export const MDXEditor = React.forwardRef<MDXEditorMethods, MDXEditorProps>((props, ref) => {
  const realmMethods = React.useRef<MDXEditorMethods | null>(null)
  const replayingRealmMethods = React.useRef<MDXEditorMethods | null>(null)
  const pendingMethodCalls = React.useRef<((methods: MDXEditorMethods) => void)[]>([])
  const preReadyMarkdown = React.useRef(props.trim === false ? props.markdown : trimMarkdown(props.markdown))
  const callWhenReady = React.useCallback((call: (methods: MDXEditorMethods) => void) => {
    const methods = realmMethods.current
    if (methods && replayingRealmMethods.current === null) {
      call(methods)
    } else {
      pendingMethodCalls.current.push(call)
    }
  }, [])
  const publicMethods = React.useMemo<MDXEditorMethods>(
    () => ({
      getMarkdown: () => realmMethods.current?.getMarkdown() ?? preReadyMarkdown.current,
      setMarkdown: (markdown) => {
        preReadyMarkdown.current = markdown
        callWhenReady((methods) => {
          methods.setMarkdown(markdown)
        })
      },
      insertMarkdown: (markdown) => {
        callWhenReady((methods) => {
          methods.insertMarkdown(markdown)
        })
      },
      focus: (callbackFn, opts) => {
        callWhenReady((methods) => {
          methods.focus(callbackFn, opts)
        })
      },
      getContentEditableHTML: () => realmMethods.current?.getContentEditableHTML() ?? '',
      getSelectionMarkdown: () => realmMethods.current?.getSelectionMarkdown() ?? ''
    }),
    [callWhenReady]
  )
  const attachRealmMethods = React.useCallback((methods: MDXEditorMethods) => {
    realmMethods.current = methods
    if (replayingRealmMethods.current === methods) {
      return
    }
    if (pendingMethodCalls.current.length === 0) {
      preReadyMarkdown.current = methods.getMarkdown()
      return
    }

    replayingRealmMethods.current = methods
    const replayNext = () => {
      if (realmMethods.current !== methods) {
        if (replayingRealmMethods.current === methods) {
          replayingRealmMethods.current = null
        }
        return
      }

      const call = pendingMethodCalls.current.shift()
      if (!call) {
        replayingRealmMethods.current = null
        preReadyMarkdown.current = methods.getMarkdown()
        return
      }

      call(methods)
      queueMicrotask(replayNext)
    }
    replayNext()
  }, [])
  const detachRealmMethods = React.useCallback((methods: MDXEditorMethods) => {
    if (realmMethods.current === methods) {
      preReadyMarkdown.current = methods.getMarkdown()
      realmMethods.current = null
    }
  }, [])

  React.useImperativeHandle(ref, () => publicMethods, [publicMethods])

  return (
    <RealmWithPlugins
      plugins={[
        corePlugin({
          contentEditableClassName: props.contentEditableClassName ?? '',
          spellCheck: props.spellCheck ?? true,
          initialMarkdown: props.markdown,
          onChange: props.onChange ?? noop,
          onBlur: props.onBlur ?? noop,
          toMarkdownOptions: props.toMarkdownOptions ?? DEFAULT_MARKDOWN_OPTIONS,
          autoFocus: props.autoFocus ?? false,
          placeholder: props.placeholder ?? '',
          readOnly: Boolean(props.readOnly),
          iconComponentFor: props.iconComponentFor ?? defaultIconComponentFor,
          suppressHtmlProcessing: props.suppressHtmlProcessing ?? false,
          allowedUnsafeHtmlTags: props.allowedUnsafeHtmlTags ?? [],
          onError: props.onError ?? noop,
          translation: props.translation ?? defaultTranslation,
          trim: props.trim ?? true,
          lexicalTheme: props.lexicalTheme,
          ...('editorState' in props ? { editorState: props.editorState } : {}),
          suppressSharedHistory: props.suppressSharedHistory ?? false,
          additionalLexicalNodes: props.additionalLexicalNodes ?? [],
          lexicalEditorNamespace: props.lexicalEditorNamespace ?? 'MDXEditor'
        }),
        ...(props.plugins ?? [])
      ]}
    >
      <EditorRootElement className={props.className} overlayContainer={props.overlayContainer}>
        <LexicalProvider>
          <RichTextEditor />
        </LexicalProvider>
      </EditorRootElement>
      <Methods onReady={attachRealmMethods} onDispose={detachRealmMethods} />
    </RealmWithPlugins>
  )
})
