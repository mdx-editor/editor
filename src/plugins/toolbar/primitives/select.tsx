import React, { JSX } from 'react'
import * as RadixSelect from '@radix-ui/react-select'
import classNames from 'classnames'
import styles from '../../../styles/ui.module.css'
import { TooltipWrap } from './TooltipWrap'
import { editorDirection$, popupContainer$, iconComponentFor$, readOnly$ } from '../../core'
import { useCellValue, useCellValues } from '@mdxeditor/gurx'

/**
 * @internal
 */
export const SelectItem = React.forwardRef<HTMLDivElement | null, { className?: string; children: React.ReactNode; value: string }>(
  ({ children, className, ...props }, forwardedRef) => {
    return (
      <RadixSelect.Item {...props} ref={forwardedRef} className={classNames(className, styles.selectItem)}>
        <RadixSelect.ItemText>{children}</RadixSelect.ItemText>
      </RadixSelect.Item>
    )
  }
)

/**
 * @internal
 */
export const SelectTrigger: React.FC<{ title: string; placeholder: string; className?: string }> = ({ title, placeholder, className }) => {
  const [readOnly, iconComponentFor] = useCellValues(readOnly$, iconComponentFor$)
  return (
    <TooltipWrap title={title}>
      <RadixSelect.Trigger
        aria-label={placeholder}
        className={classNames(styles.selectTrigger, className)}
        data-toolbar-item={true}
        disabled={readOnly}
      >
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon className={styles.selectDropdownArrow}>{iconComponentFor('arrow_drop_down')}</RadixSelect.Icon>
      </RadixSelect.Trigger>
    </TooltipWrap>
  )
}

/**
 * Radix Select root that follows the editor direction (Radix defaults to LTR).
 * @internal
 */
export const SelectRoot: React.FC<React.ComponentProps<typeof RadixSelect.Root>> = (props) => {
  const direction = useCellValue(editorDirection$)
  return <RadixSelect.Root dir={direction} {...props} />
}

/**
 * @internal
 */
export const SelectContent: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = styles.selectContainer
}) => {
  const popupContainer = useCellValue(popupContainer$)

  return (
    <RadixSelect.Portal container={popupContainer}>
      <RadixSelect.Content
        className={classNames(className, 'mdxeditor-select-content')}
        onCloseAutoFocus={(e) => {
          e.preventDefault()
        }}
        position="popper"
      >
        <RadixSelect.Viewport data-editor-dropdown={true} style={{ maxHeight: 'var(--radix-select-content-available-height)' }}>
          {children}
        </RadixSelect.Viewport>
      </RadixSelect.Content>
    </RadixSelect.Portal>
  )
}

/**
 * @internal
 */
export const SelectButtonTrigger: React.FC<{ children: React.ReactNode; title: string; className?: string }> = ({
  children,
  title,
  className
}) => {
  const [readOnly, iconComponentFor] = useCellValues(readOnly$, iconComponentFor$)
  return (
    <TooltipWrap title={title}>
      <RadixSelect.Trigger aria-label={title} className={classNames(styles.toolbarButtonSelectTrigger, className)} disabled={readOnly}>
        {children}
        <RadixSelect.Icon className={styles.selectDropdownArrow}>{iconComponentFor('arrow_drop_down')}</RadixSelect.Icon>
      </RadixSelect.Trigger>
    </TooltipWrap>
  )
}

/**
 * A toolbar primitive you can use to build dropdowns, such as the block type select.
 * @group Toolbar Primitives
 */
export const Select = <T extends string>(props: {
  value: T
  onChange: (value: T) => void
  triggerTitle: string
  placeholder: string
  disabled?: boolean
  items: ({ label: string | JSX.Element; value: T } | 'separator')[]
}) => {
  return (
    <SelectRoot value={props.value || ''} onValueChange={props.onChange} disabled={props.disabled}>
      <SelectTrigger title={props.triggerTitle} placeholder={props.placeholder} />
      <SelectContent>
        {props.items.map((item, index) => {
          if (item === 'separator') {
            // oxlint-disable-next-line react/no-array-index-key -- Separators have no state or unique value.
            return <RadixSelect.Separator key={index} />
          }
          return (
            <SelectItem key={`item-${item.value}`} value={item.value}>
              {item.label}
            </SelectItem>
          )
        })}
      </SelectContent>
    </SelectRoot>
  )
}
