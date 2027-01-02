import { tags as t } from '@lezer/highlight'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

/**
 * The default `basicLight` highlight style paints pale Nord colors on white,
 * down to 1.56:1. These are the same colors, darkened until each clears
 * WCAG AA 4.5:1 on white. Used alongside `basicLightTheme` (instead of
 * `basicLight`) so only one highlight class is applied per token.
 */
const readableCodeHighlight = HighlightStyle.define(
  [
    { tag: t.keyword, color: '#5879a1' },
    { tag: [t.name, t.deleted, t.character, t.propertyName, t.macroName], color: '#a16857' },
    { tag: [t.variableName], color: '#a16857' },
    { tag: [t.function(t.variableName)], color: '#5879a1' },
    { tag: [t.labelName], color: '#617992' },
    { tag: [t.color, t.constant(t.name), t.standard(t.name)], color: '#5879a1' },
    { tag: [t.definition(t.name), t.separator], color: '#6b7c5c' },
    { tag: [t.brace], color: '#5f7c7c' },
    { tag: [t.annotation], color: '#d30102' },
    { tag: [t.number, t.changed, t.annotation, t.modifier, t.self, t.namespace], color: '#587c87' },
    { tag: [t.typeName, t.className], color: '#877450' },
    { tag: [t.operator, t.operatorKeyword], color: '#6b7c5c' },
    { tag: [t.tagName], color: '#8b6d85' },
    { tag: [t.squareBracket], color: '#b45c64' },
    { tag: [t.angleBracket], color: '#a16857' },
    { tag: [t.attributeName], color: '#877450' },
    { tag: [t.regexp], color: '#5879a1' },
    { tag: [t.quote], color: '#3b4252' },
    { tag: [t.string], color: '#a16857' },
    { tag: t.link, color: '#5f7c7c', textDecoration: 'underline', textUnderlinePosition: 'under' },
    { tag: [t.url, t.escape, t.special(t.string)], color: '#a16857' },
    { tag: [t.meta], color: '#587c87' },
    { tag: [t.comment], color: '#434c5e', fontStyle: 'italic' },
    { tag: t.strong, fontWeight: 'bold', color: '#5879a1' },
    { tag: t.emphasis, fontStyle: 'italic', color: '#5879a1' },
    { tag: t.strikethrough, textDecoration: 'line-through' },
    { tag: t.heading, fontWeight: 'bold', color: '#5879a1' },
    { tag: t.special(t.heading1), fontWeight: 'bold', color: '#5879a1' },
    { tag: t.heading1, fontWeight: 'bold', color: '#5879a1' },
    { tag: [t.heading2, t.heading3, t.heading4], fontWeight: 'bold', color: '#5879a1' },
    { tag: [t.heading5, t.heading6], color: '#5879a1' },
    { tag: [t.atom, t.bool, t.special(t.variableName)], color: '#a16857' },
    { tag: [t.processingInstruction, t.inserted], color: '#5f7c7c' },
    { tag: [t.contentSeparator], color: '#877450' },
    { tag: t.invalid, color: '#434c5e', borderBottom: '1px dotted #d30102' }
  ],
  { themeType: 'light' }
)

const readableFold = EditorView.theme({
  '.cm-foldPlaceholder': { color: '#75767d' }
})

export const readableCodeTheme: Extension = [syntaxHighlighting(readableCodeHighlight), readableFold]
