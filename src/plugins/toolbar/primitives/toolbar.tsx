import * as RadixToolbar from '@radix-ui/react-toolbar'
import classNames from 'classnames'
import React, { JSX } from 'react'
import styles from '../../../styles/ui.module.css'
import { TooltipWrap } from './TooltipWrap'
import { SelectButtonTrigger, SelectContent, SelectItem, SelectRoot } from './select'
import { EditorInFocus, editorDirection$, editorInFocus$, readOnly$, useTranslation } from '../../core'
import { useCellValue } from '@mdxeditor/gurx'

/**
 * @internal
 */
export const Root: React.FC<{ readOnly: boolean; children: React.ReactNode; className?: string }> = ({ readOnly, children, className }) => {
  const direction = useCellValue(editorDirection$)
  const toolbarRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    const toolbar = toolbarRef.current
    const editor = toolbar?.parentElement
    if (!toolbar || !editor || typeof ResizeObserver === 'undefined') return undefined
    // CSS size containment collapses editors inside content-sized dialogs.
    const observer = new ResizeObserver(([entry]) => {
      toolbar.toggleAttribute('data-narrow', entry.contentRect.width <= 768)
    })
    observer.observe(editor)
    return () => {
      observer.disconnect()
    }
  }, [])
  return (
    <RadixToolbar.Root
      ref={toolbarRef}
      dir={direction}
      className={classNames('mdxeditor-toolbar', styles.toolbarRoot, { [styles.readOnlyToolbarRoot]: readOnly }, className)}
      {...(readOnly ? { tabIndex: -1 } : {})}
    >
      {children}
    </RadixToolbar.Root>
  )
}

/**
 * A toolbar button primitive.
 * @group Toolbar Primitives
 */
export const Button = React.forwardRef<HTMLButtonElement, RadixToolbar.ToolbarButtonProps>(({ className, ...props }, ref) => (
  <RadixToolbar.Button data-toolbar-item {...props} className={classNames(styles.toolbarButton, className)} ref={ref} />
))

/**
 * A toolbar button with tooltip primitive.
 * @group Toolbar Primitives
 */
export function ButtonWithTooltip({ title, children, ...props }: React.ComponentProps<typeof Button> & { title: string }) {
  return (
    <Button aria-label={title} {...props}>
      <TooltipWrap title={title}>{children}</TooltipWrap>
    </Button>
  )
}

/**
 * @internal
 */
export const ToolbarToggleItem = React.forwardRef<HTMLButtonElement, RadixToolbar.ToolbarToggleItemProps>(
  ({ className, ...props }, ref) => (
    <RadixToolbar.ToggleItem data-toolbar-item {...props} className={classNames(styles.toolbarToggleItem, className)} ref={ref} />
  )
)

/**
 * @internal
 */
export const SingleToggleGroup = React.forwardRef<
  HTMLDivElement,
  (Omit<RadixToolbar.ToolbarToggleGroupSingleProps, 'type'> & { type?: 'single' }) | RadixToolbar.ToolbarToggleGroupMultipleProps
>(({ className, ...props }, ref) => (
  <RadixToolbar.ToggleGroup type="single" {...props} className={classNames(styles.toolbarToggleSingleGroup, className)} ref={ref} />
))

/**
 * @internal
 */
export const ToggleSingleGroupWithItem = React.forwardRef<
  HTMLDivElement,
  Omit<RadixToolbar.ToolbarToggleGroupSingleProps, 'type'> & { on: boolean; title: string; disabled?: boolean }
>(({ on, title, children, disabled, ...props }, forwardedRef) => {
  return (
    <RadixToolbar.ToggleGroup
      type="single"
      className={styles.toolbarToggleSingleGroup}
      {...props}
      value={on ? 'on' : 'off'}
      ref={forwardedRef}
    >
      <ToolbarToggleItem aria-label={title} value="on" disabled={disabled}>
        <TooltipWrap title={title}>{children}</TooltipWrap>
      </ToolbarToggleItem>
    </RadixToolbar.ToggleGroup>
  )
})

/**
 * A toolbar primitive that allows you to build an UI with multiple non-exclusive toggle groups, like the bold/italic/underline toggle.
 * @group Toolbar Primitives
 */
export const MultipleChoiceToggleGroup: React.FC<{
  items: {
    title: string
    contents: React.ReactNode
    active: boolean
    onChange: (active: boolean) => void
    disabled?: boolean
  }[]
}> = ({ items }) => {
  return (
    <div className={styles.toolbarGroupOfGroups}>
      {items.map((item, index) => (
        <ToggleSingleGroupWithItem
          // oxlint-disable-next-line react/no-array-index-key -- Toggle slots have no ID and translated titles can repeat or change while focused.
          key={index}
          title={item.title}
          on={item.active}
          onValueChange={(v) => {
            item.onChange(v === 'on')
          }}
          disabled={item.disabled}
        >
          {item.contents}
        </ToggleSingleGroupWithItem>
      ))}
    </div>
  )
}

/**
 * A toolbar primitive that allows you to build an UI with multiple exclusive toggle groups, like the list type toggle.
 * @group Toolbar Primitives
 */
export const SingleChoiceToggleGroup = <T extends string>({
  value,
  onChange,
  className,
  ggClassName,
  items,
  disabled
}: {
  items: {
    title: string
    value: T
    contents: React.ReactNode
  }[]
  onChange: (value: T | '') => void
  value: T | ''
  ggClassName?: string
  className?: string
  disabled?: boolean
}) => {
  const t = useTranslation()

  return (
    <div className={classNames(styles.toolbarGroupOfGroups, ggClassName)}>
      <RadixToolbar.ToggleGroup
        aria-label={t('toolbar.toggleGroup', 'toggle group')}
        type="single"
        className={classNames(styles.toolbarToggleSingleGroup, className)}
        onValueChange={onChange}
        value={value || ''}
        disabled={disabled}
        onFocus={(e) => {
          e.preventDefault()
        }}
      >
        {items.map((item) => (
          <ToolbarToggleItem key={item.value} aria-label={item.title} value={item.value}>
            <TooltipWrap title={item.title}>{item.contents}</TooltipWrap>
          </ToolbarToggleItem>
        ))}
      </RadixToolbar.ToggleGroup>
    </div>
  )
}

/**
 * Use this primitive to create a toolbar button that can be either a button or a dropdown, depending on the number of items passed.
 * @group Toolbar Primitives
 */
export const ButtonOrDropdownButton = <T extends string>(props: {
  /**
   * The contents of the button - usually an icon.
   */
  children: React.ReactNode
  /**
   * The title used for the tooltip.
   */
  title: string
  /**
   * The function to execute when the button is clicked or an item is chosen from the dropdown.
   * If there is only one item in the dropdown, the value will be an empty string.
   */
  onChoose: (value: T | '') => void
  /**
   * The items to show in the dropdown.
   */
  items: {
    /**
     * The value to pass to the `onChoose` function when this item is chosen.
     */
    value: T
    /**
     * The label to show in the dropdown.
     */
    label: string | JSX.Element
  }[]
}) => {
  const readOnly = useCellValue(readOnly$)
  return (
    <>
      {props.items.length === 1 ? (
        <ButtonWithTooltip
          title={props.title}
          onClick={() => {
            props.onChoose('')
          }}
          disabled={readOnly}
        >
          {props.children}
        </ButtonWithTooltip>
      ) : (
        <SelectRoot value="" onValueChange={props.onChoose}>
          <SelectButtonTrigger title={props.title}>{props.children}</SelectButtonTrigger>

          <SelectContent className={styles.toolbarButtonDropdownContainer}>
            {props.items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </SelectRoot>
      )}
    </>
  )
}

/**
 * An object that describes a possible option to be displayed in the {@link ConditionalContents} component.
 * @group Toolbar Primitives
 */
export interface ConditionalContentsOption {
  /**
   * A function that returns `true` if the option should be displayed for the current editor in focus.
   */
  when: (rootNode: EditorInFocus | null) => boolean
  /**
   * The contents to display if the `when` function returns `true`.
   */
  contents: () => React.ReactNode
}

/**
 * A default option to be displayed in the {@link ConditionalContents} component if none of the other options match.
 * @group Toolbar Primitives
 */
export interface FallbackOption {
  /**
   * The contents to display
   */
  fallback: () => React.ReactNode
}

function isConditionalContentsOption(option: ConditionalContentsOption | FallbackOption): option is ConditionalContentsOption {
  return Object.hasOwn(option, 'when')
}

/**
 * A toolbar primitive that allows you to show different contents based on the editor that is in focus.
 * Useful for code editors that have different features and don't support rich text formatting.
 * @example
 * ```tsx
 *    <ConditionalContents
 *      options={[
 *        { when: (editor) => editor?.editorType === 'codeblock', contents: () => <ChangeCodeMirrorLanguage /> },
 *        {
 *          fallback: () => (
 *            <>
 *              <UndoRedo />
 *              <BoldItalicUnderlineToggles />
 *              <InsertCodeBlock />
 *            </>
 *          )
 *        }
 *      ]}
 *    />
 * ```
 * @group Toolbar Primitives
 */
export const ConditionalContents: React.FC<{
  /**
   * A set of options that define the contents to show based on the editor that is in focus.
   * Can be either a {@link ConditionalContentsOption} or a {@link FallbackOption}.
   * See the {@link ConditionalContents} documentation for an example.
   */
  options: (ConditionalContentsOption | FallbackOption)[]
}> = ({ options }) => {
  const editorInFocus = useCellValue(editorInFocus$)
  const contents = React.useMemo(() => {
    const option = options.find((candidate) => !isConditionalContentsOption(candidate) || candidate.when(editorInFocus))
    return option ? (isConditionalContentsOption(option) ? option.contents() : option.fallback()) : null
  }, [options, editorInFocus])

  return <div style={{ display: 'flex', flexWrap: 'inherit' }}>{contents}</div>
}

/**
 * A toolbar primitive that allows you to show a separator between toolbar items.
 * By default, the separator is styled as vertical line.
 * @group Toolbar Primitives
 */
export const Separator = RadixToolbar.Separator
