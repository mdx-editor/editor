# Contributing to MDXEditor

## Getting Started

Use the Node.js version in `.nvmrc` and pnpm 12.30.1 as pinned in `package.json`. Keep npm available for the isolated consumer checks. Install dependencies with the committed lockfile.

```bash
pnpm install --frozen-lockfile
```

Run the development server with component examples:

```bash
pnpm run dev
```

This starts Ladle on <http://localhost:61000> where you can browse and test the examples.

## Development Commands

**Build and development:**

- `pnpm run build` - Build the library with Vite+
- `pnpm run dev` - Start Ladle dev server (component explorer)
- `pnpm start` - Alias for `pnpm run dev`

**Code quality:**

- `pnpm run typecheck` - Run TypeScript type checking
- `pnpm run lint` - Lint source files with Oxlint and import checks
- `pnpm run format:check` - Check source formatting with Oxfmt
- `pnpm run format` - Format source with Oxfmt

Lint errors and formatting differences fail CI. Run `pnpm run lint` locally to see advisory warnings. CI uses `--quiet` to annotate only errors. Oxlint handles JSX references and unused variables together. Its core rules cover empty functions, array constructors, unused expressions and useless constructors. TypeScript rejects legacy octal literals. React lifecycle checks and type-aware deprecation checks cover deprecated APIs, but cannot flag every historical React API accessed through untyped values. The manifest check catches undeclared imports even when they resolve locally.

The build uses TypeScript 7 throughout. `vp build` emits JavaScript and CSS, then `vp pack` bundles declarations with `tsgo`. API docs use the pinned `typedoc-ts7` fork under the `typedoc` alias for Markdown plugin compatibility. Revisit the alias when [upstream TypeDoc supports TypeScript 7](https://github.com/TypeStrong/typedoc/issues/3098).

**Testing:**

- `pnpm test` - Run Vite+ Vitest in watch mode
- `pnpm run test:once` - Run Vite+ Vitest once (CI mode)
- `pnpm run test:compat` - Run the focused jsdom and three-browser Lexical compatibility gate
- `pnpm run test:lexical-versions` - Assert that the complete installed Lexical graph is on the supported lockstep version
- `pnpm run test:package` - Pack the built library and verify React 18 and React 19 consumers
- `pnpm run test:cross-version` - Replay the compatibility fixture through the packed package and the published legacy package

Tests are located in `src/test/**/*.test.{ts,tsx}`

### Editing performance

When changing code that runs on each edit, check how the work grows with document size. The tests in `src/test/maxlength-source-mode.test.tsx` count Markdown imports and editor creation during edits to a 100 KB document. The list tests count sibling reads to catch repeated scans. These checks run in the normal pull request suite. Prefer operation counts for CI because elapsed time varies across runners.

### Browser compatibility tests

Install the Playwright-matched browsers once after installing dependencies:

```bash
pnpm exec playwright install chromium firefox webkit
```

The browser tooling requires Node.js 18 or newer. This does not change the library's published Node.js engine support.

Run the complete Lexical compatibility contract with `pnpm run test:compat`. The focused commands below localize a failure without replaying every passing phase:

```bash
pnpm run test:compat:unit
pnpm run test:browser
pnpm run test:browser --project=chromium
pnpm run test:browser --project=firefox
pnpm run test:browser --project=webkit
pnpm run test:browser --project=chromium --grep CX-3
```

Playwright owns the Ladle service and port `61000` for browser runs, including shutdown after success or failure. Do not start a separate Ladle process on that port while running the suite. Failure traces, screenshots, and videos are written under `test-results/`; the HTML report is written to `playwright-report/`. CI uploads both directories when the browser job fails.

The paste scenario dispatches a real DOM `ClipboardEvent` with `text/plain` data as a deterministic browser-handling proxy. It does not certify OS clipboard permissions or integration. Mobile browsers and exhaustive IME behavior are outside this compatibility gate.

### Packed-package compatibility tests

Build the package and install the Playwright-matched Chromium browser before running the package gates:

```bash
pnpm run build
pnpm exec playwright install chromium
pnpm run test:package
pnpm run test:cross-version
```

Both commands pack `dist`, create disposable consumers, and use an isolated temporary npm cache. `test:package` typechecks, Vite-bundles, serves, and renders the artifact with the pinned React 18 and React 19 toolchains. `test:cross-version` captures the packed package's public-ref Markdown, installs published `@mdxeditor/editor@4.0.4` with its complete Lexical graph pinned to 0.35.0, and directly replays the captured document.

Use these failure-local commands while iterating:

```bash
pnpm run test:package --react=18
pnpm run test:package --react=19
pnpm run test:cross-version
```

The gates require npm registry access for their disposable installations. They own their Chromium pages, preview servers, allocated loopback ports, tarballs, caches, and temporary applications, and clean them up on success or failure.

## Project Architecture

MDXEditor is built on:

- **React 18/19** with TypeScript
- **Lexical** - Facebook's extensible text editor framework
- **Gurx** - Reactive state management library
- **MDAST** - Markdown abstract syntax tree

### Plugin System

The editor uses a plugin architecture with Gurx for state management. Each feature is implemented as a plugin that can:

- Register custom Lexical nodes
- Add markdown import/export visitors
- Provide toolbar UI components
- Manage feature-specific state

**Plugin structure:**

```typescript
export const myPlugin = realmPlugin({
  init: (realm, params) => {
    /* register nodes, visitors, cells */
  },
  postInit: (realm, params) => {
    /* access other plugins' state */
  },
  update: (realm, params) => {
    /* handle prop updates */
  }
})
```

### Key Directories

- `src/plugins/` - Plugin implementations (headings, lists, table, image, codeblock, etc.)
- `src/plugins/core/` - Core plugin with fundamental functionality
- `src/plugins/toolbar/` - Toolbar UI components
- `src/examples/` - Ladle stories (component examples)
- `src/jsx-editors/` - Editors for JSX components
- `src/directive-editors/` - Editors for directives (admonitions, etc.)
- `src/styles/` - CSS modules and theming
- `src/utils/` - Utility functions
- `src/test/` - Test files

### Markdown Conversion

The editor maintains bidirectional conversion between markdown and Lexical's internal state:

**Import (Markdown → Lexical):**

- Parses markdown to MDAST using micromark
- Converts MDAST nodes to Lexical nodes using the `MdastImportVisitor` interface

**Export (Lexical → Markdown):**

- Converts Lexical nodes to MDAST using `LexicalExportVisitor` interface
- Serializes MDAST to markdown

Each plugin registers both import and export visitors for its node types.

## Coding Conventions

- Use path alias `@/` for imports from `src/` directory
- CSS Modules with camelCase class names
- Gurx exports suffixed with `$` (e.g., `markdown$`, `applyBlockType$`)
- Lexical functions prefixed with `$` for editor read/update cycles (e.g., `$isCodeBlockNode`)
- TypeScript strict mode enabled

## Adding a New Feature

1. Create a new plugin in `src/plugins/your-feature/`
2. Implement custom Lexical nodes if needed
3. Add MDAST import/export visitors for markdown conversion
4. Add toolbar components if needed
5. Create examples in `src/examples/`
6. Write tests in `src/test/`
7. Export the plugin from `src/index.ts`

## Pull Requests

- Ensure `pnpm run typecheck` and `pnpm run lint` pass
- Add tests for new features
- Update examples in `src/examples/` to demonstrate the feature
- Keep commits focused and well-described
