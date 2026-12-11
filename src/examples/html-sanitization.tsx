import React from 'react'
import { MDXEditor, MDXEditorMethods, imagePlugin, tablePlugin } from '../'

// Each payload sets a window flag if it runs; tests/browser/html-sanitization.spec.ts asserts that none is set.
const untrustedHtml = `
<iframe src="javascript:parent.__xss_iframe_js=1"></iframe>

<iframe srcdoc="<img src=x onerror=parent.__xss_srcdoc=1>"></iframe>

<object data="javascript:parent.__xss_object=1"></object>

<div onmouseover="window.__xss_hover=1" style="width:100%;height:200px">hover target</div>

<details open ontoggle="window.__xss_toggle=1">details</details>

<form action="javascript:window.__xss_form=1"><button>submit</button></form>

| cell |
| --- |
| <details open ontoggle="window.__xss_table=1">nested</details> |
`

export function UntrustedHtml() {
  return <MDXEditor markdown={untrustedHtml} plugins={[tablePlugin()]} />
}

export function SuppressedHtmlImage() {
  return <MDXEditor markdown={`<img src="x" onerror="window.__xss_img=1">`} plugins={[imagePlugin()]} suppressHtmlProcessing />
}

export function ExportedImage() {
  const ref = React.useRef<MDXEditorMethods>(null)
  const [markdown, setMarkdown] = React.useState('')
  return (
    <>
      <MDXEditor ref={ref} markdown={`<img src="x" srcset="x" onerror="window.__xss_img_export=1" />`} plugins={[imagePlugin()]} />
      <button
        onClick={() => {
          setMarkdown(ref.current?.getMarkdown() ?? '')
        }}
      >
        Export markdown
      </button>
      <pre aria-label="Exported markdown">{markdown}</pre>
    </>
  )
}

export function AllowedIframe() {
  return (
    <MDXEditor
      markdown={`
<iframe src="https://example.invalid/embed" title="allowed embed"></iframe>

<iframe src="javascript:parent.__xss_iframe_js=1" title="javascript embed"></iframe>

<iframe srcdoc="<img src=x onerror=parent.__xss_srcdoc=1>" title="srcdoc embed"></iframe>

| cell |
| --- |
| <iframe src="https://example.invalid/cell" title="cell embed"></iframe> |
`}
      plugins={[tablePlugin()]}
      allowedUnsafeHtmlTags={['iframe']}
    />
  )
}
