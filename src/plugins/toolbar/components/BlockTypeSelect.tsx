import { $createHeadingNode, $createQuoteNode } from '@lexical/rich-text'
import { useCellValue, usePublisher } from '@mdxeditor/gurx'
import { $createParagraphNode } from 'lexical'
import React, { JSX } from 'react'
import { BlockType, activePlugins$, convertSelectionToNode$, currentBlockType$, useTranslation } from '../../core'
import { allowedHeadingLevels$, type HEADING_LEVEL } from '../../headings'
import { Select } from '.././primitives/select'

/**
 * A toolbar component that allows the user to change the block type of the current selection.
 * Supports paragraphs, headings and block quotes.
 * @group Toolbar Components
 */
export const BlockTypeSelect = () => {
  const activePlugins = useCellValue(activePlugins$)
  const hasQuote = activePlugins.includes('quote')
  const hasHeadings = activePlugins.includes('headings')
  if (hasHeadings) return <HeadingBlockSelect hasQuote={hasQuote} />
  return hasQuote ? <BlockSelect hasQuote /> : null
}

function HeadingBlockSelect({ hasQuote }: { hasQuote: boolean }) {
  const levels = useCellValue(allowedHeadingLevels$)
  return <BlockSelect hasQuote={hasQuote} levels={levels} />
}

function BlockSelect({ hasQuote, levels }: { hasQuote: boolean; levels?: readonly HEADING_LEVEL[] }) {
  const convertSelectionToNode = usePublisher(convertSelectionToNode$)
  const currentBlockType = useCellValue(currentBlockType$)
  const t = useTranslation()
  const items: { label: string | JSX.Element; value: BlockType }[] = [
    { label: t('toolbar.blockTypes.paragraph', 'Paragraph'), value: 'paragraph' }
  ]

  if (hasQuote) {
    items.push({ label: t('toolbar.blockTypes.quote', 'Quote'), value: 'quote' })
  }

  if (levels) {
    items.push(
      ...levels.map((n) => ({ label: t('toolbar.blockTypes.heading', 'Heading {{level}}', { level: n }), value: `h${n}` }) as const)
    )
  }

  return (
    <Select<BlockType>
      value={currentBlockType}
      onChange={(blockType) => {
        switch (blockType) {
          case 'quote':
            convertSelectionToNode(() => $createQuoteNode())
            break
          case 'paragraph':
            convertSelectionToNode(() => $createParagraphNode())
            break
          case '':
            break
          default:
            if (blockType.startsWith('h')) {
              convertSelectionToNode(() => $createHeadingNode(blockType))
            } else {
              throw new Error(`Unknown block type: ${blockType}`)
            }
        }
      }}
      triggerTitle={t('toolbar.blockTypeSelect.selectBlockTypeTooltip', 'Select block type')}
      placeholder={t('toolbar.blockTypeSelect.placeholder', 'Block type')}
      items={items}
    />
  )
}
