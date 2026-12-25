import React from 'react'
import { MDXEditor, GenericDirectiveEditor, GenericJsxEditor, directivesPlugin, jsxPlugin, codeBlockPlugin, codeMirrorPlugin } from '../'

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
