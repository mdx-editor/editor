import React from 'react'
import { DiffSourceToggleWrapper, diffSourcePlugin, headingsPlugin, maxLengthPlugin, MDXEditor, toolbarPlugin } from '..'

export function Bare() {
  return <MDXEditor plugins={[maxLengthPlugin(100)]} autoFocus={true} markdown={'hello world'} onChange={console.log} />
}

export function SourceMode() {
  return (
    <MDXEditor
      plugins={[
        maxLengthPlugin(20),
        headingsPlugin(),
        diffSourcePlugin({ diffMarkdown: 'Hello', viewMode: 'source' }),
        toolbarPlugin({ toolbarContents: () => <DiffSourceToggleWrapper>Limit: 20 characters</DiffSourceToggleWrapper> })
      ]}
      markdown="Hello"
      onChange={console.log}
    />
  )
}
