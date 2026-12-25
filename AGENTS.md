# AGENTS.md

This file provides guidance to coding agents working in this repository.

## Project Overview

MDXEditor is an open-source React component for rich-text markdown editing built on top of Lexical. It provides WYSIWYG markdown editing with support for MDX, tables, images, code blocks, JSX components, and more.

**Key technologies:**

- React 18/19 with TypeScript
- Lexical (Facebook's text editor framework)
- Gurx (reactive state management library)
- pnpm (package management)
- Vite+ (Vite library builds, Vitest, Oxlint and Oxfmt)
- Ladle (component development)
- MDAST (markdown abstract syntax tree)

## Development Commands

Use the Node version from `.nvmrc` and the pnpm version pinned in `package.json`. Run `pnpm install --frozen-lockfile`. The packed consumer fixtures still use npm.

**Build and development:**

```bash
pnpm run build          # Build the library with Vite+
pnpm run dev            # Start Ladle dev server (component explorer)
pnpm start              # Alias for pnpm run dev
```

**Code quality:**

```bash
pnpm run typecheck      # Run TypeScript type checking (no emit)
pnpm run lint           # Lint source files with Oxlint and import checks
pnpm run format:check  # Check formatting with Oxfmt
pnpm run format        # Format source with Oxfmt
```

**Testing:**

```bash
pnpm test               # Run Vite+ Vitest in watch mode
pnpm run test:once      # Run Vite+ Vitest once (CI mode)
pnpm run test:compat    # Run focused jsdom and three-browser compatibility tests
pnpm run test:browser   # Run the complete Playwright browser suite
pnpm run test:package   # Verify packed React 18 and React 19 consumers
pnpm run test:cross-version # Verify Markdown replay through the legacy package
pnpm run test:lexical-versions # Assert the installed Lexical graph is lockstep
```

**Tests are located in:** `src/test/**/*.test.{ts,tsx}`

### Browser Tests in Codex on macOS

When running under Codex's managed sandbox on macOS, request elevated execution before the first invocation of any command that launches a native browser. Do not attempt it sandboxed first.

This includes:

- `pnpm run test:browser`
- `pnpm run test:package`
- `pnpm run test:cross-version`
- direct Playwright commands
- any other command launching Chromium, Firefox, or WebKit

Sandboxed browser launches can fail during macOS Mach-port or GUI application registration, producing OS crash reports with signatures such as:

- `MachPortRendezvousServer`
- `bootstrap_check_in ... Permission denied (1100)`
- `_RegisterApplication`
- `SIGTRAP` or startup-time `SIGABRT`

These failures are environmental only when they occur before page creation. Assertion failures, page errors, or crashes after navigation are genuine test failures and must not be automatically retried as environmental failures.

Keep lint, typecheck, Vitest, builds, and other non-browser commands sandboxed. After browser tests, verify that owned servers and port `61000` were cleaned up.

**Other utilities:**

```bash
pnpm run build:docs:api           # Generate API docs with typedoc
pnpm run image-upload-backend     # Start example file upload server on port 65432
pnpm run export-icons             # Export icons from Figma
```

## Architecture

### Plugin System

The editor is built around a **plugin architecture** using Gurx (reactive state management):

- **RealmPlugin**: Core plugin interface with `init`, `postInit`, and `update` lifecycle methods
- **realmPlugin()**: Factory function to create plugins that accept parameters
- Plugins are initialized in `RealmWithPlugins` component which creates a Gurx Realm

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

### State Management with Gurx

Gurx primitives are exported with `$` suffix:

- **Cells** (state): `markdown$`, `rootEditor$`, `activeEditor$`, `readOnly$`, etc.
- **Signals** (actions): `insertMarkdown$`, `setMarkdown$`, `applyBlockType$`, etc.

Use React hooks to interact with Gurx:

```typescript
const [markdown, rootEditor] = useCellValues(markdown$, rootEditor$)
const applyBlockType = usePublisher(applyBlockType$)
```

### Lexical Integration

- **Root editor** (`rootEditor$`): Main Lexical editor instance
- **Active editor** (`activeEditor$`): Can be root or nested editor (e.g., code blocks)
- **Custom Lexical nodes**: Each feature typically registers custom LexicalNode subclasses
- **Dollar-prefixed functions** (e.g., `$isCodeBlockNode`): Follow Lexical conventions, used within editor read/update cycles

### Markdown <-> Lexical Conversion

The editor maintains bidirectional conversion between markdown and Lexical's internal state:

**Import (Markdown → Lexical):**

- `importMarkdownToLexical.ts`: Parses markdown to MDAST, then converts to Lexical nodes
- **MdastImportVisitor**: Interface for converting MDAST nodes to Lexical nodes
- Uses micromark + mdast-util libraries for parsing

**Export (Lexical → Markdown):**

- `exportMarkdownFromLexical.ts`: Converts Lexical nodes to MDAST, then serializes to markdown
- **LexicalExportVisitor**: Interface for converting Lexical nodes to MDAST
- Uses mdast-util-to-markdown for serialization

Each plugin typically registers both import and export visitors for its node types.

### Key Source Directories

- **src/plugins/**: Plugin implementations (core, toolbar, headings, lists, table, image, codeblock, jsx, directives, etc.)
- **src/plugins/core/**: Core plugin with fundamental functionality, state management, and base visitors
- **src/plugins/toolbar/**: Toolbar UI components and primitives
- **src/examples/**: Ladle stories (component examples/demos)
- **src/jsx-editors/**: Editors for JSX components
- **src/directive-editors/**: Editors for directives (e.g., admonitions)
- **src/styles/**: CSS modules and theming
- **src/utils/**: Utility functions
- **src/test/**: Test files

### Build Configuration

- **Vite+**: Vite library mode with preserveModules for tree-shaking
- **CSS Modules**: Scoped with camelCaseOnly convention
- **TypeScript**: Strict mode, path alias `@/*` → `src/*`
- **SVG**: Loaded as React components via vite-plugin-svgr (replaces black with currentColor)
- **External packages**: All dependencies and peerDependencies are externalized in the build

## Conventions

- Path alias: Use `@/` for imports from `src/` directory
- CSS Modules: Use camelCase for class names
- Gurx exports: Suffix with `$` (e.g., `markdown$`, `applyBlockType$`)
- Lexical functions: Prefix with `$` for functions used in editor read/update cycles (e.g., `$isCodeBlockNode`)
- Plugin nodes: Custom Lexical nodes typically stored in plugin directories
- Visitors: Separate files for MDAST and Lexical visitors per feature
