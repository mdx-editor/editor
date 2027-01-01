import type { ToMarkdownExtension } from '../../exportMarkdownFromLexical'

/**
 * MDX reads an unindented block that starts with "import " or "export " as JavaScript.
 * Encode the space after the word, so a sentence such as "import your contacts" stays text.
 */
export const esmSafeTextToMarkdown: ToMarkdownExtension = {
  unsafe: [
    {
      before: '^\\n(?:import|export)',
      character: ' ',
      inConstruct: 'phrasing',
      // These prefix or indent their content, so it cannot start a JavaScript block.
      notInConstruct: ['blockquote', 'listItem', 'mdxJsxFlowElement']
    }
  ]
}
