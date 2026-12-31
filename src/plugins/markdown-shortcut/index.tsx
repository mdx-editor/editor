/* oxlint-disable typescript/no-deprecated -- The legacy React horizontal-rule path remains the compatibility implementation; extension migration is tracked separately. */
import React from 'react'
import {
  BOLD_ITALIC_STAR,
  BOLD_ITALIC_UNDERSCORE,
  BOLD_STAR,
  BOLD_UNDERSCORE,
  CHECK_LIST,
  CODE,
  ElementTransformer,
  INLINE_CODE,
  ITALIC_STAR,
  ITALIC_UNDERSCORE,
  LINK,
  MultilineElementTransformer,
  ORDERED_LIST,
  QUOTE,
  Transformer,
  UNORDERED_LIST
} from '@lexical/markdown'
import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin'
import { $createHeadingNode, $isHeadingNode, HeadingNode } from '@lexical/rich-text'
import { $getEditor, $getNodeByKey, $isElementNode, $isLineBreakNode, $isTextNode, $onUpdate, ElementNode, LexicalNode } from 'lexical'
import { useCellValue } from '@mdxeditor/gurx'
import { realmPlugin } from '../../RealmWithPlugins'
import { $createCodeBlockNode, $isCodeBlockNode, CodeBlockNode } from '../codeblock/CodeBlockNode'
import { activePlugins$, addComposerChild$, addNestedEditorChild$, addTableCellEditorChild$ } from '../core'
import { allowedHeadingLevels$ } from '../headings'
import { $createHorizontalRuleNode, $isHorizontalRuleNode, HorizontalRuleNode } from '@lexical/react/LexicalHorizontalRuleNode'

/**
 * A plugin that adds markdown shortcuts to the editor.
 * @group Markdown Shortcuts
 */
export const markdownShortcutPlugin = realmPlugin({
  init(realm) {
    realm.pubIn({
      [addComposerChild$]: () => <MarkdownShortcuts />,
      [addNestedEditorChild$]: () => <MarkdownShortcuts />,
      [addTableCellEditorChild$]: () => <MarkdownShortcuts excludeLists />
    })
  }
})

const MarkdownShortcuts: React.FC<{ excludeLists?: boolean }> = ({ excludeLists = false }) => {
  // Read reactively: plugins listed after markdownShortcutPlugin register themselves after its init runs.
  const pluginIds = useCellValue(activePlugins$)
  const allowedHeadingLevels = useCellValue(allowedHeadingLevels$)
  // headingsPlugin republishes its levels on every editor render, usually as a new array with the same contents.
  const headingPattern = pluginIds.includes('headings') ? allowedHeadingLevels.map((level) => '#'.repeat(level)).join('|') : ''
  const transformers = React.useMemo(() => {
    const activeTransformers = pickTransformersForActivePlugins(pluginIds, headingPattern)
    return excludeLists ? activeTransformers.filter((t) => !LIST_TRANSFORMERS.has(t)) : activeTransformers
  }, [pluginIds, headingPattern, excludeLists])
  return <MarkdownShortcutPlugin transformers={transformers} />
}

const createBlockNode = (createNode: (match: string[]) => ElementNode): ElementTransformer['replace'] => {
  return (parentNode, children, match) => {
    const node = createNode(match)
    node.append(...children)
    parentNode.replace(node)
    node.select(0, 0)
  }
}

const THEMATIC_BREAK: ElementTransformer = {
  dependencies: [HorizontalRuleNode],
  export: (node: LexicalNode) => {
    return $isHorizontalRuleNode(node) ? '***' : null
  },
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode, _1, _2, isImport) => {
    const line = $createHorizontalRuleNode()

    // TODO: Get rid of isImport flag
    if (isImport || parentNode.getNextSibling() != null) {
      parentNode.replace(line)
    } else {
      parentNode.insertBefore(line)
    }

    line.selectNext()
  },
  type: 'element'
}

const LIST_TRANSFORMERS: ReadonlySet<Transformer> = new Set([ORDERED_LIST, UNORDERED_LIST, CHECK_LIST])

function $canConvertToCode(node: LexicalNode): boolean {
  if ($isTextNode(node) || $isLineBreakNode(node)) return true
  return $isElementNode(node) && node.isInline() && !node.isEmpty() && node.getChildren().every($canConvertToCode)
}

function pickTransformersForActivePlugins(pluginIds: string[], headingPattern: string) {
  const transformers: Transformer[] = [
    BOLD_ITALIC_STAR,
    BOLD_ITALIC_UNDERSCORE,
    BOLD_STAR,
    BOLD_UNDERSCORE,
    INLINE_CODE,
    ITALIC_STAR,
    ITALIC_UNDERSCORE
    // HIGHLIGHT,
    // STRIKETHROUGH
  ]

  if (headingPattern) {
    const headingRegExp = new RegExp(`^(${headingPattern})\\s`)

    const HEADING: ElementTransformer = {
      dependencies: [HeadingNode],
      export: (node, exportChildren) => {
        if (!$isHeadingNode(node)) {
          return null
        }
        const level = Number(node.getTag().slice(1))
        return '#'.repeat(level) + ' ' + exportChildren(node)
      },
      regExp: headingRegExp,
      replace: createBlockNode((match) => {
        const tag = (['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const)[match[1].length - 1]
        return $createHeadingNode(tag)
      }),
      type: 'element'
    }
    transformers.push(HEADING)
  }

  if (pluginIds.includes('thematicBreak')) {
    transformers.push(THEMATIC_BREAK)
  }

  if (pluginIds.includes('quote')) {
    transformers.push(QUOTE)
  }

  if (pluginIds.includes('link')) {
    transformers.push(LINK)
  }
  if (pluginIds.includes('lists')) {
    transformers.push(ORDERED_LIST, UNORDERED_LIST, CHECK_LIST)
  }

  if (pluginIds.includes('codeblock')) {
    const codeTransformerCopy: MultilineElementTransformer = {
      ...CODE,
      dependencies: [CodeBlockNode],
      replace: (parentNode, children, match) => {
        // A code block cannot preserve embedded content, including an image inside a link.
        if (children && !children.every($canConvertToCode)) return false
        const code = children?.map((child) => child.getTextContent()).join('') ?? ''
        const codeBlockNode = $createCodeBlockNode({ code, language: match[2] ?? '', meta: '' })
        // Keep a valid selection until the decorator mounts.
        parentNode.selectPrevious()
        parentNode.replace(codeBlockNode)
        const editor = $getEditor()
        const key = codeBlockNode.getKey()
        $onUpdate(() => {
          const root = editor.getRootElement()
          // React commits the decorator subscription after Lexical adds the trailing paragraph.
          queueMicrotask(() => {
            if (!root || root.ownerDocument.activeElement !== root || !editor.isEditable()) return
            const latest = editor.read(() => $getNodeByKey(key))
            if ($isCodeBlockNode(latest)) latest.select()
          })
        })
        return true
      }
    }
    transformers.push(codeTransformerCopy)
  }

  return transformers
}
