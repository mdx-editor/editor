import React from 'react'
import {
  AdmonitionDirectiveDescriptor,
  MDXEditor,
  MDXEditorMethods,
  GenericDirectiveEditor,
  GenericJsxEditor,
  directivesPlugin,
  jsxPlugin,
  codeBlockPlugin,
  codeMirrorPlugin
} from '../'

const initial = 'Hello {user.name} :tag[one]{title="before"} <Tag title="before">two</Tag> end\n\n```js\n```'

export function Editing() {
  const [readOnly, setReadOnly] = React.useState(false)
  const [markdown, setMarkdown] = React.useState(initial)
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setReadOnly(!readOnly)
        }}
      >
        {readOnly ? 'Unlock' : 'Lock'}
      </button>
      <MDXEditor
        markdown={initial}
        readOnly={readOnly}
        onChange={setMarkdown}
        plugins={[
          directivesPlugin({
            directiveDescriptors: [
              {
                name: 'tag',
                testNode: (node) => node.name === 'tag',
                attributes: ['title'],
                hasChildren: true,
                Editor: GenericDirectiveEditor
              }
            ]
          }),
          jsxPlugin({
            jsxComponentDescriptors: [
              { name: 'Tag', kind: 'text', props: [{ name: 'title', type: 'string' }], hasChildren: true, Editor: GenericJsxEditor }
            ]
          }),
          codeBlockPlugin(),
          codeMirrorPlugin({ codeBlockLanguages: { js: 'JavaScript' }, autoLoadLanguageSupport: false })
        ]}
      />
      <pre aria-label="Current Markdown">{markdown}</pre>
    </>
  )
}

const nestedAdmonitions = '::::note\nouter\n\n:::tip\ninner\n:::\n::::'

export function ReplaceMarkdownWhileNestedFocused() {
  const ref = React.useRef<MDXEditorMethods>(null)
  const [markdown, setMarkdown] = React.useState(nestedAdmonitions)
  return (
    <>
      <p>
        Click inside the inner tip and type some text, then click &quot;Replace markdown&quot;. The editor should replace the document with
        &quot;changed&quot; without errors while focus is still inside the nested editor.
      </p>
      <button
        type="button"
        onMouseDown={(event) => {
          event.preventDefault()
        }}
        onClick={() => ref.current?.setMarkdown('changed')}
      >
        Replace markdown
      </button>
      <button
        type="button"
        onMouseDown={(event) => {
          event.preventDefault()
        }}
        onClick={() => ref.current?.focus(undefined, { defaultSelection: 'rootEnd' })}
      >
        Focus root
      </button>
      <MDXEditor
        ref={ref}
        markdown={nestedAdmonitions}
        onChange={setMarkdown}
        plugins={[directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] })]}
      />
      <pre aria-label="Last change">{markdown}</pre>
    </>
  )
}
