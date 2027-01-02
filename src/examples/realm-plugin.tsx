import React from 'react'
import { RealmWithPlugins, realmPlugin } from '../RealmWithPlugins'
import { Cell, useCellValue } from '@mdxeditor/gurx'
import { MDXEditor } from '../MDXEditor'
import { addBottomAreaChild$, historyState$ } from '../plugins/core'

const cell$ = Cell('foo', (r) => {
  r.sub(cell$, (v) => {
    console.log(v)
  })
})

const dumbPlugin = realmPlugin<string>({
  init: (realm, cellValue) => {
    realm.pubIn({
      [cell$]: cellValue
    })
  },
  update: (realm, cellValue) => {
    realm.pubIn({
      [cell$]: cellValue
    })
  }
})

function Child() {
  const cellValue = useCellValue(cell$)
  return <div>{cellValue}</div>
}

export function Example() {
  const [prop, setProp] = React.useState('foo')
  return (
    <div>
      <button
        onClick={() => {
          setProp('bar')
        }}
      >
        Change prop
      </button>
      <RealmWithPlugins plugins={[dumbPlugin(prop)]}>
        <Child />
      </RealmWithPlugins>
    </div>
  )
}

function HistoryInspector() {
  const history = useCellValue(historyState$)
  const [summary, setSummary] = React.useState('')
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setSummary(`Undo: ${history.undoStack.length}, Redo: ${history.redoStack.length}`)
        }}
      >
        Inspect history
      </button>
      <output>{summary}</output>
    </div>
  )
}

const historyInspectorPlugin = realmPlugin({
  init(realm) {
    realm.pub(addBottomAreaChild$, HistoryInspector)
  }
})

export function InspectHistory() {
  return <MDXEditor markdown="Edit this text, then inspect the history." plugins={[historyInspectorPlugin()]} />
}
