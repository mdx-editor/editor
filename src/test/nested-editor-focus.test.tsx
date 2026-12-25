import { Realm } from '@mdxeditor/gurx'
import { act, render } from '@testing-library/react'
import { $getSelection, getNearestEditorFromDOMNode } from 'lexical'
import React from 'react'
import { expect, it } from 'vite-plus/test'
import { AdmonitionDirectiveDescriptor } from '../directive-editors/AdmonitionDirectiveDescriptor'
import { MDXEditor } from '../MDXEditor'
import { editorInFocus$ } from '../plugins/core'
import { $isDirectiveNode, directivesPlugin, type DirectiveEditorProps } from '../plugins/directives'

it.each([false, true])('focuses a node selected before its nested editor exists, unless focus moved (moved=%s)', async (moved) => {
  let realm!: Realm
  const other = React.createRef<HTMLButtonElement>()

  function Editor(props: DirectiveEditorProps) {
    const { lexicalNode } = props
    // Layout effects run before the nested editor is created.
    React.useLayoutEffect(() => {
      lexicalNode.select()
      if (moved) other.current!.focus()
    }, [lexicalNode])
    return <AdmonitionDirectiveDescriptor.Editor {...props} />
  }

  const { container } = render(
    <>
      <button ref={other}>other</button>
      <MDXEditor
        markdown={':::note\ntext\n:::'}
        plugins={[
          {
            postInit: (r) => {
              realm = r
            }
          },
          directivesPlugin({ directiveDescriptors: [{ ...AdmonitionDirectiveDescriptor, Editor }] })
        ]}
      />
    </>
  )
  await act(async () => {
    await Promise.resolve()
  })

  const nested = getNearestEditorFromDOMNode(container.querySelector('[contenteditable="true"] [contenteditable="true"]'))!
  expect(nested.getEditorState().read($getSelection) !== null).toBe(!moved)
  expect($isDirectiveNode(realm.getValue(editorInFocus$)?.rootNode)).toBe(!moved)
  if (moved) expect(other.current).toHaveFocus()
})
