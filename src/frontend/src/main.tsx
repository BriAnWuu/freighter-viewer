import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { viewerStore } from './state/store.ts'
import { connectUrl } from './state/url.ts'

// Once, outside React: StrictMode runs effects twice in development, which
// would start two loads.
connectUrl(viewerStore)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
