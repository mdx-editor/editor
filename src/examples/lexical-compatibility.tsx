import React from 'react'
import { LexicalCompatibilityHarness } from '../test/fixtures/LexicalCompatibilityHarness'

import {
  AdmonitionDirectiveDescriptor,
  BlockTypeSelect,
  ChangeCodeMirrorLanguage,
  ConditionalContents,
  CreateLink,
  ListsToggle,
  MDXEditor,
  codeBlockPlugin,
  codeMirrorPlugin,
  directivesPlugin,
  headingsPlugin,
  imagePlugin,
  linkDialogPlugin,
  linkPlugin,
  listsPlugin,
  markdownShortcutPlugin,
  quotePlugin,
  tablePlugin,
  thematicBreakPlugin,
  toolbarPlugin
} from '..'

export const Compatibility = () => <LexicalCompatibilityHarness />

export function SelectionChanges() {
  const [readOnly, setReadOnly] = React.useState(false)
  const [markdown, setMarkdown] = React.useState('')
  return (
    <>
      <button
        onClick={() => {
          setReadOnly(!readOnly)
        }}
      >
        Toggle read only
      </button>
      <MDXEditor
        markdown={
          '***\n\nStart\n\nBefore ![dot](https://example.com/dot.png) after\n\n[**format**](https://example.com/link)\n\nDestination\n\n:::note\nInside\n:::\n\n| Cell |\n| --- |\n| Text |\n\n```txt\ncode\n```\n\nEnd\n\n***'
        }
        readOnly={readOnly}
        onChange={setMarkdown}
        plugins={[
          headingsPlugin(),
          quotePlugin(),
          listsPlugin(),
          markdownShortcutPlugin(),
          linkPlugin(),
          linkDialogPlugin(),
          tablePlugin(),
          imagePlugin(),
          thematicBreakPlugin(),
          directivesPlugin({ directiveDescriptors: [AdmonitionDirectiveDescriptor] }),
          codeBlockPlugin(),
          codeMirrorPlugin({ codeBlockLanguages: { txt: 'Plain text', js: 'JavaScript' }, autoLoadLanguageSupport: false }),
          toolbarPlugin({
            toolbarContents: () => (
              <ConditionalContents
                options={[
                  { when: (editor) => editor?.editorType === 'codeblock', contents: () => <ChangeCodeMirrorLanguage /> },
                  {
                    fallback: () => (
                      <>
                        <BlockTypeSelect />
                        <ListsToggle />
                        <CreateLink />
                      </>
                    )
                  }
                ]}
              />
            )
          })
        ]}
      />
      <output aria-label="Saved document">{markdown}</output>
    </>
  )
}
