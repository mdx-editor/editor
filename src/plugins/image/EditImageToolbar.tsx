import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext'
import { useCellValues, usePublisher } from '@mdxeditor/gurx'
import classNames from 'classnames'
import { $getNodeByKey } from 'lexical'
import React, { JSX } from 'react'
import { disableImageSettingsButton$, openEditImageDialog$, parseImageDimension } from '.'
import styles from '../../styles/ui.module.css'
import { activeEditor$, iconComponentFor$, readOnly$, useTranslation } from '../core'

export interface EditImageToolbarProps {
  nodeKey: string
  imageSource: string
  initialImagePath: string | null
  title: string
  alt: string
  width?: number | 'inherit'
  height?: number | 'inherit'
}

export function EditImageToolbar(props: EditImageToolbarProps): JSX.Element {
  const { nodeKey, imageSource, initialImagePath, title, alt, width, height } = props
  const [disableImageSettingsButton, iconComponentFor, readOnly] = useCellValues(disableImageSettingsButton$, iconComponentFor$, readOnly$)
  const [editor] = useLexicalComposerContext()
  const openEditImageDialog = usePublisher(openEditImageDialog$)
  const setActiveEditor = usePublisher(activeEditor$)
  const t = useTranslation()

  const toolbarRef = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    const image = toolbar?.parentElement?.querySelector('img')
    if (!toolbar || !image) return undefined
    // Keep the center of small images selectable without hitting either action.
    const measure = () => {
      toolbar.toggleAttribute('data-below', image.offsetWidth <= toolbar.offsetWidth * 2 || image.offsetHeight <= toolbar.offsetHeight * 2)
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(image)
    observer.observe(toolbar)
    return () => {
      observer.disconnect()
    }
  }, [])

  return (
    <div ref={toolbarRef} className={styles.editImageToolbar}>
      <button
        className={styles.iconButton}
        type="button"
        title={t('imageEditor.deleteImage', 'Delete image')}
        disabled={readOnly}
        onClick={(e) => {
          e.preventDefault()
          editor.update(() => {
            $getNodeByKey(nodeKey)?.remove()
          })
        }}
      >
        {iconComponentFor('delete_small')}
      </button>
      {!disableImageSettingsButton && (
        <button
          type="button"
          className={classNames(styles.iconButton, styles.editImageButton)}
          title={t('imageEditor.editImage', 'Edit image')}
          disabled={readOnly}
          onClick={() => {
            // A toolbar button can be clicked before its nested editor is selected.
            setActiveEditor(editor)
            openEditImageDialog({
              nodeKey: nodeKey,
              initialValues: {
                src: initialImagePath ?? imageSource,
                title,
                altText: alt,
                width: parseImageDimension(width),
                height: parseImageDimension(height)
              }
            })
          }}
        >
          {iconComponentFor('settings')}
        </button>
      )}
    </div>
  )
}
