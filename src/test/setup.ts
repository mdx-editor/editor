import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

afterEach(cleanup)

// jsdom has neither DragEvent nor ClipboardEvent; @lexical/utils' eventFiles()
// references both (matching by constructor name) for every drop and paste.
if (!('DragEvent' in globalThis)) Object.assign(globalThis, { DragEvent: class DragEvent extends MouseEvent {} })
if (!('ClipboardEvent' in globalThis)) Object.assign(globalThis, { ClipboardEvent: class ClipboardEvent extends Event {} })
