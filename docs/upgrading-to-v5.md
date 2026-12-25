---
title: Upgrading to v5
slug: upgrading-to-v5
position: 100
---

# Upgrading to v5

MDXEditor 5 upgrades the public `lexical` export from 0.48 to 0.54. The editor still reads and writes Markdown and supports React 18 and 19. If you use only the built-in plugins, you can keep your existing Markdown and imports.

## Custom plugins

Use ESM imports. If you install Lexical packages directly, align all of them with the editor's 0.54 version. Multiple copies can give a plugin a different command or node identity from the editor.

```ts
import { lexical } from '@mdxeditor/editor'
```

- Let `registerCommand` infer the payload from the command. An Enter handler must accept a null event. Check for `'clipboardData' in event` and a non-null transfer before handling a clipboard paste. Return `false` for unrelated events.
- Use node guards to narrow traversal and lookup results. Lexical removed unchecked type arguments. Replace `a.getCommonAncestor(b)` with `lexical.$getCommonAncestor(a, b)?.commonAncestor ?? null`. To preserve the previous behavior, pass the parents of non-element nodes.
- Read undo availability from the `canUndo` and `canRedo` signals of `HistoryExtension` in new integrations. The older availability commands are deprecated.

## Selection changes

Lexical now runs `SELECTION_CHANGE_COMMAND` before it updates the DOM. An exception in a raw command listener can cancel the edit. Read pending state inside the command and use `lexical.$onUpdate` for work that needs the committed DOM.

MDXEditor publishes `currentSelection$` and `currentFormat$` from the committed state. A selection subscriber can read the anchor synchronously. To edit the document, start an editor update. Observer failures surface through the host error handler and the edit remains committed.

See the [Lexical changelog](https://github.com/meta/lexical/blob/v0.54.0/CHANGELOG.md) for the full list of changes.
