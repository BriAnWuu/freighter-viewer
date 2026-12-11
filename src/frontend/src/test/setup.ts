import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Testing Library unmounts rendered trees after each test only when Vitest
// globals are on; they are off here, so do it explicitly.
afterEach(cleanup)
