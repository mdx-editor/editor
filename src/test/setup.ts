import { afterEach } from 'vite-plus/test'
import { cleanup } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

afterEach(cleanup)
