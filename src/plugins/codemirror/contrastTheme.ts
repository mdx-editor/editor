import { tags as t } from '@lezer/highlight'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
// @lezer/highlight and @codemirror/language come in through the CodeMirror
// packages this file already uses. They are not direct dependencies.
import { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

/**
 * The default code theme paints pale Nord colors on white, down to 1.56:1.
 * These are the same colors, darkened until each clears WCAG AA 4.5:1 on
 * white. They sit above the default theme and only replace its token colors.
 */
const readableCodeHighlight = HighlightStyle.define([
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
  { tag: t.link, color: '#5f7c7c' },
  { tag: [t.url, t.escape, t.special(t.string)], color: '#a16857' },
  { tag: [t.meta], color: '#587c87' },
  { tag: [t.comment], color: '#434c5e' },
  { tag: t.strong, color: '#5879a1' },
  { tag: t.emphasis, color: '#5879a1' },
  { tag: t.heading, color: '#5879a1' },
  { tag: t.special(t.heading1), color: '#5879a1' }
])

const readableFold = EditorView.theme({
  '.cm-foldPlaceholder': { color: '#75767d' }
})

export const readableCodeTheme: Extension = [syntaxHighlighting(readableCodeHighlight), readableFold]
