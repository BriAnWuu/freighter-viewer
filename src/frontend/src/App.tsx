import { Viewer } from './scene/Viewer.tsx'
import { AppHeader } from './ui/AppHeader.tsx'

export default function App() {
  return (
    <div className="app">
      <AppHeader />
      <Viewer />
    </div>
  )
}
