import React from 'react'
import { describe, expect, it } from 'vite-plus/test'
import { render } from '@testing-library/react'
import { MDXEditor, MDXEditorMethods, imagePlugin, linkPlugin } from '../'

// oxlint-disable-next-line typescript/no-unsafe-member-access
;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

function roundTrip(markdown: string) {
  const ref = React.createRef<MDXEditorMethods>()
  render(<MDXEditor ref={ref} markdown={markdown} plugins={[linkPlugin(), imagePlugin()]} />)
  return ref.current?.getMarkdown().trim()
}

describe('linked images', () => {
  it('round-trips an image wrapped in a link', () => {
    const md = '[![alt text](https://example.com/img.png "the title")](https://example.com)'
    expect(roundTrip(md)).toEqual(md)
  })

  it('round-trips a plain image', () => {
    const md = '![alt text](https://example.com/img.png)'
    expect(roundTrip(md)).toEqual(md)
  })
})

it.each(['<img src={photo} width="12" />', 'Before <img src={photo} /> after', '<img src={photo} {...props} />'])(
  'preserves an expression image in %s',
  (markdown) => {
    expect(roundTrip(markdown)).toBe(markdown)
  }
)

it.each([false, true])('preserves literal image dimensions with suppressHtmlProcessing=%s', (suppress) => {
  for (const width of ['auto', '50%', '12px', '0', '12']) {
    const ref = React.createRef<MDXEditorMethods>()
    render(
      <MDXEditor
        ref={ref}
        markdown={'<img src="photo.png" width="' + width + '" height="25%" />'}
        suppressHtmlProcessing={suppress}
        plugins={[imagePlugin()]}
      />
    )
    expect(ref.current!.getMarkdown()).toContain('width="' + width + '"')
    expect(ref.current!.getMarkdown()).toContain('height="25%"')
  }
})
