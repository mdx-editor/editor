---
title: HTML support
slug: html-support
position: 98
---

# HTML Support

Markdown documents can occasionally include additional HTML elements. Out of the box, MDXEditor converts those into
generic HTML nodes, which extend [Lexical's Element nodes](https://lexical.dev/docs/concepts/nodes#elementnode). This allows the user to edit the HTML content (i.e. the nested markdown inside those elements).

**Note:** while using HTML can be tempting (and easy when it comes to parsing/rendering afterward), it goes against the principles of markdown being human-readable, limited by intention format. If you need to extend the tooling available, it's better to consider directives and custom JSX components instead.

Out of the box, the editor does not include a UI that allows the user to add, remove, or configure the HTML elements' properties. You can, however, use the Lexical API to build toolbar components that do so. Below is a simple example of a toolbar component that lets the user change the CSS class of the element under the cursor. You can replace the input with a dropdown or a UI of your choice.

```tsx
const HTMLToolbarComponent = () => {
  const [currentSelection, activeEditor] = useCellValues(currentSelection$, activeEditor$)

  const currentHTMLNode = React.useMemo(() => {
    return (
      activeEditor?.getEditorState().read(() => {
        const selectedNodes = currentSelection?.getNodes() || []
        if (selectedNodes.length === 1) {
          return $getNearestNodeOfType(selectedNodes[0], GenericHTMLNode)
        } else {
          return null
        }
      }) || null
    )
  }, [currentSelection, activeEditor])

  return (
    <>
      <input
        disabled={currentHTMLNode === null}
        value={getCssClass(currentHTMLNode)}
        onChange={(e) => {
          activeEditor?.update(
            () => {
              const attributesWithoutClass = currentHTMLNode?.getAttributes().filter((attr) => attr.name !== 'class') || []
              const newClassAttr: MdxJsxAttribute = { type: 'mdxJsxAttribute', name: 'class', value: e.target.value }
              currentHTMLNode?.updateAttributes([...attributesWithoutClass, newClassAttr])
            },
            { discrete: true }
          )
          e.target.focus()
        }}
      />
    </>
  )
}

function getCssClass(node: GenericHTMLNode | null) {
  return (node?.getAttributes().find((attr) => attr.name === 'class')?.value as string) ?? ''
}
```

## Security

The editor treats HTML in the markdown as untrusted. The rules below apply to the editor view only. The markdown that the editor exports keeps the original HTML unchanged.

- **Elements.** The editor does not render `script`, `iframe`, `object`, `embed`, `base`, `meta`, `link`, `style`, `form`, `input`, `button`, `select`, `textarea` and `dialog` elements. It renders a plain `div` or `span` with a `data-mdx-blocked-tag` attribute in their place, and their content stays editable. Form controls are in this list because a control in the editor becomes part of a form that contains the editor, and can submit it or add fields to it.
- **Attributes.** The editor sets only the attributes from an allow list of presentation and structure attributes, such as `class`, `style`, `title`, `href`, `src`, `colspan`, `width`, and the `aria-*` attributes. It removes all other attributes. This includes event handlers (`onclick`, `onerror` and others), `srcdoc`, `id` and `name` (they can shadow elements of your page), `data-*` attributes and attributes that libraries such as htmx or Alpine act on, and the attributes that connect an element to a form (`form`, `formaction`, `action`, `for`).
- **URLs.** The editor removes URL attributes (`href`, `src`, `poster`, `cite`, `data`) whose scheme is not `http`, `https`, `mailto`, `sms` or `tel`. It keeps `target` only when its value is `_blank`.
- **Inline styles.** The editor keeps the `style` declarations that change how the content looks: text, font, color, background color, border, spacing, size and layout inside the content. It removes all other declarations, such as `position`, `z-index` and `opacity`, and each declaration that loads a resource with `url()`.
- **Classes.** The editor keeps `class`, without the class names of its own UI. The CSS of your page applies to these classes. If your page has classes that position an element over the page (for example utility classes such as `fixed`), an author can use them.
- **Remote content.** Media elements such as `video` and `audio` load their `http` and `https` sources when the document opens, as markdown images do. The server of that source sees the request.

If your CSS selects elements in the editor by `id` or by a `data-*` attribute, use a class.

If you trust every author of the markdown and need some of the blocked elements in the view, for example video embeds, pass them to the `allowedUnsafeHtmlTags` prop. The attribute rules above still apply. A `button` that you allow always gets `type="button"`, and an `input` cannot have the type `submit`, `image` or `reset`.

```tsx
<MDXEditor markdown={markdown} allowedUnsafeHtmlTags={['iframe']} />
```

The editor does not sanitize its output. Before you render the markdown from the editor anywhere else, sanitize the resulting HTML, for example with [DOMPurify](https://github.com/cure53/DOMPurify) or [rehype-sanitize](https://github.com/rehypejs/rehype-sanitize).
