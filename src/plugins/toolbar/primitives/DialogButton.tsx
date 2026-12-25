import * as Dialog from '@radix-ui/react-dialog'
import * as RadixToolbar from '@radix-ui/react-toolbar'

import React from 'react'

import classNames from 'classnames'
import { useCombobox } from 'downshift'
import { popupContainer$, iconComponentFor$, readOnly$, useTranslation } from '../../core'
import styles from '../../../styles/ui.module.css'
import { TooltipWrap } from './TooltipWrap'
import { useCellValue, useCellValues } from '@mdxeditor/gurx'

const MAX_SUGGESTIONS = 20
const EMPTY_SUGGESTIONS: string[] = []

/**
 * Use this primitive to create a toolbar button that opens a dialog with a text input, autocomplete suggestions, and a submit button.
 * @group Toolbar Primitives
 */
export const DialogButton = React.forwardRef<
  HTMLButtonElement,
  {
    /**
     * The autocomplete suggestions to show in the dialog input.
     */
    autocompleteSuggestions?: string[]
    /**
     * The callback to call when the dialog is submitted. The callback receives the value of the text input as a parameter.
     */
    onSubmit: (value: string) => void
    /**
     * The title to show in the tooltip of the toolbar button.
     */
    tooltipTitle: string
    /**
     * The contents of the button. Usually an icon.
     * @example
     * ```tsx
     * <DialogButton buttonContent={<CustomIcon />} />
     * ```
     */
    buttonContent?: React.ReactNode
    /**
     * The placeholder text to show in the dialog input.
     */
    dialogInputPlaceholder: string
    /**
     * The title of the submit button.
     */
    submitButtonTitle: string
  }
>(
  (
    { autocompleteSuggestions = EMPTY_SUGGESTIONS, submitButtonTitle, dialogInputPlaceholder, onSubmit, tooltipTitle, buttonContent },
    forwardedRef
  ) => {
    const [popupContainer, readOnly] = useCellValues(popupContainer$, readOnly$)
    const [open, setOpen] = React.useState(false)
    const [draft, setDraft] = React.useState('')

    const onSubmitCallback = React.useCallback(
      (value: string) => {
        onSubmit(value)
        setOpen(false)
      },
      [onSubmit]
    )

    return (
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (next) setDraft('')
          setOpen(next)
        }}
      >
        <Dialog.Trigger asChild>
          <RadixToolbar.Button aria-label={tooltipTitle} className={styles.toolbarButton} ref={forwardedRef} disabled={readOnly}>
            <TooltipWrap title={tooltipTitle}>{buttonContent}</TooltipWrap>
          </RadixToolbar.Button>
        </Dialog.Trigger>
        <Dialog.Portal container={popupContainer}>
          <Dialog.Overlay className={styles.dialogOverlay} />
          <Dialog.Content className={styles.dialogContent}>
            <Dialog.Title className={styles.visuallyHidden}>{tooltipTitle}</Dialog.Title>
            <Dialog.Description className={styles.visuallyHidden}>{dialogInputPlaceholder}</Dialog.Description>
            <DialogForm
              draft={draft}
              onDraftChange={setDraft}
              submitButtonTitle={submitButtonTitle}
              autocompleteSuggestions={autocompleteSuggestions}
              onSubmitCallback={onSubmitCallback}
              dialogInputPlaceholder={dialogInputPlaceholder}
            />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }
)

const DialogForm: React.FC<{
  draft: string
  onDraftChange: (value: string) => void
  submitButtonTitle: string
  autocompleteSuggestions: string[]
  dialogInputPlaceholder: string
  onSubmitCallback: (value: string) => void
}> = ({ draft, onDraftChange, autocompleteSuggestions, onSubmitCallback, dialogInputPlaceholder, submitButtonTitle }) => {
  const [items, setItems] = React.useState(autocompleteSuggestions.slice(0, MAX_SUGGESTIONS))
  const iconComponentFor = useCellValue(iconComponentFor$)
  const t = useTranslation()

  const enableAutoComplete = autocompleteSuggestions.length > 0

  const {
    isOpen,
    getToggleButtonProps,
    getMenuProps,
    getInputProps,
    highlightedIndex,
    getItemProps,
    inputValue: currentValue,
    selectedItem
  } = useCombobox({
    initialInputValue: draft,
    onInputValueChange({ inputValue }) {
      onDraftChange(inputValue ?? '')
      inputValue = inputValue?.toLowerCase() ?? ''
      const matchingItems = []
      for (const suggestion of autocompleteSuggestions) {
        if (suggestion.toLowerCase().includes(inputValue)) {
          matchingItems.push(suggestion)
          if (matchingItems.length >= MAX_SUGGESTIONS) {
            break
          }
        }
      }
      setItems(matchingItems)
    },
    items,
    itemToString(item) {
      return item ?? ''
    }
  })

  const onKeyDownEH = React.useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Escape') {
        e.currentTarget.form?.reset()
      } else if (e.key === 'Enter' && (!isOpen || items.length === 0)) {
        e.preventDefault()
        onSubmitCallback(e.currentTarget.value)
      }
    },
    [isOpen, items, onSubmitCallback]
  )

  // oxlint-disable-next-line typescript/no-unsafe-assignment
  const downshiftInputProps = getInputProps()

  // oxlint-disable-next-line typescript/no-unsafe-assignment
  const inputProps = {
    ...downshiftInputProps,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDownEH(e)
      // oxlint-disable-next-line typescript/no-unsafe-member-access, typescript/no-unsafe-call
      downshiftInputProps.onKeyDown(e)
    }
  }

  const onSubmitEH = (e: React.FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    onSubmitCallback(currentValue)
  }

  const dropdownIsVisible = isOpen && items.length > 0
  return (
    <form onSubmit={onSubmitEH} className={classNames(styles.dialogForm)}>
      <div className={styles.linkDialogInputContainer}>
        <div data-visible-dropdown={dropdownIsVisible} className={styles.linkDialogInputWrapper}>
          <input
            placeholder={dialogInputPlaceholder}
            className={styles.linkDialogInput}
            {...inputProps}
            autoFocus
            size={30}
            data-editor-dialog={true}
          />
          {enableAutoComplete && (
            <button aria-label="toggle menu" type="button" {...getToggleButtonProps()}>
              {iconComponentFor('arrow_drop_down')}
            </button>
          )}
        </div>

        <div className={styles.downshiftAutocompleteContainer}>
          <ul {...getMenuProps()} data-visible={dropdownIsVisible}>
            {items.map((item, index: number) => (
              <li
                data-selected={selectedItem === item}
                data-highlighted={highlightedIndex === index}
                // oxlint-disable-next-line react/no-array-index-key -- Suggestions can repeat and Downshift identifies each option by position.
                key={`${index}:${item}`}
                {...getItemProps({ item, index })}
              >
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <button
        type="submit"
        title={submitButtonTitle}
        aria-label={submitButtonTitle}
        className={classNames(styles.actionButton, styles.primaryActionButton)}
      >
        {iconComponentFor('check')}
      </button>

      <Dialog.Close aria-label={t('dialog.close', 'Close dialog')} className={styles.actionButton}>
        {iconComponentFor('close')}
      </Dialog.Close>
    </form>
  )
}
