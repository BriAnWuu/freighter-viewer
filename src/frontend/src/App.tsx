import { Viewer } from './scene/Viewer.tsx'
import { AppHeader } from './ui/AppHeader.tsx'
import { DetailsColumn } from './ui/DetailsColumn.tsx'
import { HierarchyTree } from './ui/HierarchyTree.tsx'

export default function App() {
  return (
    <div className="app">
      <AppHeader />
      <main className="app-main">
        <aside className="sidebar">
          <HierarchyTree />
        </aside>
        <Viewer />
        <aside className="details">
          <DetailsColumn />
        </aside>
      </main>
    </div>
  )
}
