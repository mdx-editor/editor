import React, { JSX } from 'react'

import type { BaseSelection, LexicalEditor } from 'lexical'

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useLexicalNodeSelection } from '@lexical/react/useLexicalNodeSelection'
import { mergeRegister } from '@lexical/utils'
import { useCellValues } from '@mdxeditor/gurx'
import classNames from 'classnames'
import {
  $getNodeByKey,
  $getSelection,
  $isNodeSelection,
  $setSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  DRAGSTART_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_ESCAPE_COMMAND,
  SELECTION_CHANGE_COMMAND
} from 'lexical'
import { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx'
import {
  disableImageResize$,
  editImageToolbarComponent$,
  imagePlaceholder$ as imagePlaceholderComponent$,
  imagePreviewHandler$,
  allowSetImageDimensions$
} from '.'
import styles from '../../styles/ui.module.css'
import { readOnly$ } from '../core'
import { sanitizeHtmlAttributes } from '../core/htmlSanitization'
import { $isImageNode } from './ImageNode'
import ImageResizer from './ImageResizer'

const BROKEN_IMG_URI =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(/* xml */ `
    <svg id="imgLoadError" xmlns="http://www.w3.org/2000/svg" width="100" height="100">
      <rect x="0" y="0" width="100" height="100" fill="none" stroke="red" stroke-width="4" stroke-dasharray="4" />
      <text x="50" y="55" text-anchor="middle" font-size="20" fill="red">⚠️</text>
    </svg>
`)

export interface ImageEditorProps {
  nodeKey: string
  src: string
  alt?: string
  title?: string
  width: number | 'inherit'
  height: number | 'inherit'
  rest: (MdxJsxAttribute | MdxJsxExpressionAttribute)[]
}

// https://css-tricks.com/pre-caching-image-with-react-suspense/
const imgCache = {
  __cache: {} as Record<string, string | Promise<void>>,
  read(src: string) {
    if (!this.__cache[src]) {
      this.__cache[src] = new Promise<void>((resolve) => {
        const img = new Image()
        img.addEventListener('error', () => {
          this.__cache[src] = BROKEN_IMG_URI
          resolve()
        })
        img.addEventListener('load', () => {
          this.__cache[src] = src
          resolve()
        })
        img.src = src
      })
    }
    if (this.__cache[src] instanceof Promise) {
      // oxlint-disable-next-line typescript/only-throw-error
      throw this.__cache[src]
    }
    return this.__cache[src] as string
  }
}

function LazyImage({
  title,
  alt,
  className,
  imageRef,
  src,
  width,
  height
}: {
  title: string
  alt: string
  className: string | null
  imageRef: { current: null | HTMLImageElement }
  src: string
  width: number | string
  height: number | string
}) {
  return (
    <img
      className={className ?? undefined}
      alt={alt}
      src={imgCache.read(src)}
      title={title}
      ref={imageRef}
      draggable="false"
      width={width}
      height={height}
    />
  )
}

export function ImageEditor({ src, title, alt, nodeKey, width, height, rest }: ImageEditorProps): JSX.Element | null {
  const [ImagePlaceholderComponent, disableImageResize, allowSetImageDimensions, imagePreviewHandler, readOnly, EditImageToolbar] =
    useCellValues(
      imagePlaceholderComponent$,
      disableImageResize$,
      allowSetImageDimensions$,
      imagePreviewHandler$,
      readOnly$,
      editImageToolbarComponent$
    )

  const imageRef = React.useRef<null | HTMLImageElement>(null)
  const buttonRef = React.useRef<HTMLButtonElement | null>(null)
  const [isSelected, setSelected, clearSelection] = useLexicalNodeSelection(nodeKey)
  const [editor] = useLexicalComposerContext()
  const [selection, setSelection] = React.useState<BaseSelection | null>(null)
  const activeEditorRef = React.useRef<LexicalEditor | null>(null)
  const [isResizing, setIsResizing] = React.useState<boolean>(false)
  const [imageSource, setImageSource] = React.useState<string | null>(null)

  const onDelete = React.useCallback(
    (payload: KeyboardEvent) => {
      if (isSelected && $isNodeSelection($getSelection())) {
        const event: KeyboardEvent = payload
        event.preventDefault()
        const node = $getNodeByKey(nodeKey)
        if ($isImageNode(node)) {
          node.remove()
        }
      }
      return false
    },
    [isSelected, nodeKey]
  )

  const onEnter = React.useCallback(
    (event: KeyboardEvent | null) => {
      const latestSelection = $getSelection()
      const buttonElem = buttonRef.current
      if (isSelected && $isNodeSelection(latestSelection) && latestSelection.getNodes().length === 1) {
        if (buttonElem !== null && buttonElem !== document.activeElement) {
          event?.preventDefault()
          buttonElem.focus()
          return true
        }
      }
      return false
    },
    [isSelected]
  )

  const onEscape = React.useCallback(
    (event: KeyboardEvent) => {
      if (buttonRef.current === event.target) {
        $setSelection(null)
        editor.update(() => {
          setSelected(true)
          const parentRootElement = editor.getRootElement()
          if (parentRootElement !== null) {
            parentRootElement.focus()
          }
        })
        return true
      }
      return false
    },
    [editor, setSelected]
  )

  React.useEffect(() => {
    let cancelled = false
    const loadPreview = async () => {
      if (imagePreviewHandler) setImageSource(null)
      const preview = imagePreviewHandler ? await imagePreviewHandler(src) : src
      if (!cancelled) setImageSource(preview)
    }
    loadPreview().catch((error: unknown) => {
      if (!cancelled) console.error(error)
    })
    return () => {
      cancelled = true
    }
  }, [src, imagePreviewHandler])

  React.useEffect(() => {
    if (allowSetImageDimensions && imageRef.current) {
      const { current: image } = imageRef

      syncDimensionWithImageResizer(image, 'width', width)
      syncDimensionWithImageResizer(image, 'height', height)
    }
  }, [allowSetImageDimensions, width, height])

  const onImageClick = (event: React.MouseEvent) => {
    // React bubbles portal clicks through the host app before they reach Lexical's root listener.
    queueMicrotask(() => {
      if (event.isPropagationStopped() && event.target === imageRef.current && editor.isEditable()) {
        editor.dispatchCommand(CLICK_COMMAND, event.nativeEvent)
      }
    })
  }

  React.useEffect(() => {
    let isMounted = true
    const unregister = mergeRegister(
      editor.registerUpdateListener(({ editorState }) => {
        if (isMounted) {
          setSelection(editorState.read(() => $getSelection()))
        }
      }),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        (_, activeEditor) => {
          activeEditorRef.current = activeEditor
          return false
        },
        COMMAND_PRIORITY_LOW
      ),
      editor.registerCommand<MouseEvent>(
        CLICK_COMMAND,
        (payload) => {
          const event = payload

          if (isResizing) {
            return true
          }
          if (event.target === imageRef.current) {
            if (event.shiftKey) {
              setSelected(!isSelected)
            } else {
              clearSelection()
              setSelected(true)
            }
            return true
          }

          return false
        },
        COMMAND_PRIORITY_LOW
      ),
      editor.registerCommand(
        DRAGSTART_COMMAND,
        (event) => {
          if (event.target === imageRef.current) {
            // TODO This is just a temporary workaround for FF to behave like other browsers.
            // Ideally, this handles drag & drop too (and all browsers).
            event.preventDefault()
            return true
          }
          return false
        },
        COMMAND_PRIORITY_LOW
      ),
      editor.registerCommand(KEY_DELETE_COMMAND, onDelete, COMMAND_PRIORITY_LOW),
      editor.registerCommand(KEY_BACKSPACE_COMMAND, onDelete, COMMAND_PRIORITY_LOW),
      editor.registerCommand(KEY_ENTER_COMMAND, onEnter, COMMAND_PRIORITY_LOW),
      editor.registerCommand(KEY_ESCAPE_COMMAND, onEscape, COMMAND_PRIORITY_LOW)
    )
    return () => {
      isMounted = false
      unregister()
    }
  }, [clearSelection, editor, isResizing, isSelected, onDelete, onEnter, onEscape, setSelected])

  const onResizeEnd = (nextWidth: 'inherit' | number, nextHeight: 'inherit' | number) => {
    // Delay hiding the resize bars for click case
    setTimeout(() => {
      setIsResizing(false)
    }, 200)

    editor.update(() => {
      const node = $getNodeByKey(nodeKey)
      if ($isImageNode(node)) {
        node.setWidthAndHeight(nextWidth, nextHeight)
      }
    })
  }

  const onResizeStart = () => {
    setIsResizing(true)
  }

  const draggable = $isNodeSelection(selection)
  const isFocused = isSelected

  const passedClassName = React.useMemo(() => {
    if (rest.length === 0) {
      return null
    }
    const className = rest.find((attr) => attr.type === 'mdxJsxAttribute' && (attr.name === 'class' || attr.name === 'className'))
    // React renders this image, so the sanitizing in GenericHTMLNode does not reach it.
    return className ? (sanitizeHtmlAttributes([className], 'img')[0]?.value ?? null) : null
  }, [rest])

  function displayDimension(name: 'width' | 'height', value: number | 'inherit') {
    const literal = rest.find((attr) => attr.type === 'mdxJsxAttribute' && attr.name === name)
    return value === 'inherit' && typeof literal?.value === 'string' ? literal.value : value
  }

  return imageSource !== null ? (
    <React.Suspense fallback={ImagePlaceholderComponent ? <ImagePlaceholderComponent /> : null}>
      <div className={styles.imageWrapper} data-editor-block-type="image">
        <div className={styles.imageFrame}>
          <div draggable={draggable} onClick={onImageClick}>
            <LazyImage
              width={displayDimension('width', width)}
              height={displayDimension('height', height)}
              className={classNames(
                {
                  [styles.focusedImage]: isFocused
                },
                passedClassName
              )}
              src={imageSource}
              title={title ?? ''}
              alt={alt ?? ''}
              imageRef={imageRef}
            />
          </div>
          {draggable && isFocused && !disableImageResize && (
            <ImageResizer editor={editor} imageRef={imageRef} onResizeStart={onResizeStart} onResizeEnd={onResizeEnd} />
          )}
        </div>
        {readOnly || (
          <EditImageToolbar
            nodeKey={nodeKey}
            imageSource={imageSource}
            initialImagePath={imagePreviewHandler ? src : null}
            title={title ?? ''}
            alt={alt ?? ''}
            width={width}
            height={height}
          />
        )}
      </div>
    </React.Suspense>
  ) : null
}

const syncDimensionWithImageResizer = (image: HTMLImageElement, key: 'width' | 'height', value: number | 'inherit') => {
  if (typeof value === 'number') {
    image.style[key] = `${value}px`
  } else {
    image.style.removeProperty(key)
  }
}
