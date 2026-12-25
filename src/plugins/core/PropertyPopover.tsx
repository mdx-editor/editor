import * as RadixPopover from '@radix-ui/react-popover'
import React from 'react'
import { useForm } from 'react-hook-form'
import styles from '../../styles/ui.module.css'

import { useCellValue, useRealm } from '@mdxeditor/gurx'
import { iconComponentFor$, readOnly$, useTranslation } from '.'
import { PopoverContent, PopoverPortal } from './ui/PopoverUtils'

/**
 * A React component that can be used in custom editors to edit the properties of the node.
 * Displays a simple, static key/value editing UI in a popover.
 * @group Custom Editor Primitives
 */
export const PropertyPopover: React.FC<{
  /**
   * The properties to edit. The key is the name of the property, and the value is the initial value.
   */
  properties: Record<string, string>
  /**
   * Triggered when the user edits the property values.
   */
  onChange: (values: Record<string, string>) => void
  /**
   * The title to display in the popover.
   */
  title: string
}> = ({ title, properties, onChange }) => {
  const realm = useRealm()
  const readOnly = useCellValue(readOnly$)
  const [open, setOpen] = React.useState(false)
  const iconComponentFor = useCellValue(iconComponentFor$)
  const t = useTranslation()

  const { register, handleSubmit, reset } = useForm({ defaultValues: properties })

  React.useEffect(() => {
    if (readOnly) {
      // oxlint-disable-next-line react/set-state-in-effect -- Discard the open draft so unlocking cannot reopen it.
      setOpen(false)
      reset(properties)
    }
  }, [readOnly, reset, properties])

  return (
    <RadixPopover.Root
      open={open && !readOnly}
      onOpenChange={(v) => {
        // Undo and redo can replace the properties while the form is closed.
        if (v) reset(properties)
        setOpen(v)
      }}
    >
      <RadixPopover.Trigger
        disabled={readOnly}
        className={styles.iconButton}
        aria-label={t('jsxEditor.editProperties', 'Edit {{componentName}} properties', { componentName: title })}
        title={t('jsxEditor.editProperties', 'Edit {{componentName}} properties', { componentName: title })}
      >
        <div>{iconComponentFor('settings')}</div>
      </RadixPopover.Trigger>
      <PopoverPortal>
        <PopoverContent>
          <form
            onSubmit={(e) => {
              void handleSubmit((values) => {
                if (!realm.getValue(readOnly$)) onChange(values)
              })(e)
              setOpen(false)
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <h3 className={styles.propertyPanelTitle}>{title} Attributes</h3>
            <table className={styles.propertyEditorTable}>
              <thead>
                <tr>
                  <th className={styles.readOnlyColumnCell}>Attribute</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {Object.keys(properties).map((propName) => (
                  <tr key={propName}>
                    <th className={styles.readOnlyColumnCell}> {propName} </th>
                    <td>
                      <input {...register(propName)} className={styles.propertyEditorInput} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2}>
                    <div className={styles.buttonsFooter}>
                      <button type="submit" className={styles.primaryButton}>
                        Save
                      </button>
                      <button
                        type="reset"
                        className={styles.secondaryButton}
                        onClick={(e) => {
                          e.preventDefault()
                          reset(properties)
                          setOpen(false)
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </form>
        </PopoverContent>
      </PopoverPortal>
    </RadixPopover.Root>
  )
}
