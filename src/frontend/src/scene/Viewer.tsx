import { Grid, OrbitControls, useProgress } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useState } from 'react'
import { useViewer } from '../state/store.ts'
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx'
import { AircraftModel } from './AircraftModel.tsx'

/** 3D view. Units are metres in the ADR 0005 frame (+Y up, +Z toward the nose). */
export function Viewer() {
  const aircraftId = useViewer((s) =>
    s.status === 'ready' ? (s.bundle?.aircraft.id ?? null) : null,
  )
  const [modelError, setModelError] = useState<{
    aircraftId: string
    message: string
  } | null>(null)
  const failed = modelError !== null && modelError.aircraftId === aircraftId

  return (
    <div className="viewer">
      <Canvas
        camera={{ position: [60, 30, 30], fov: 40, near: 0.5, far: 2000 }}
      >
        <color attach="background" args={['#e9eaec']} />
        <hemisphereLight args={['#ffffff', '#8a8780', 1.4]} />
        <directionalLight position={[40, 70, 50]} intensity={1.8} />
        <directionalLight position={[-50, 30, -40]} intensity={0.5} />
        <Grid
          args={[200, 200]}
          cellSize={1}
          sectionSize={10}
          position={[0, 0, -30]}
          infiniteGrid
          fadeDistance={250}
          cellColor="#c9c9cc"
          sectionColor="#a9a9ae"
        />
        {aircraftId && (
          <ErrorBoundary
            key={aircraftId}
            fallback={null}
            onError={(error) =>
              setModelError({ aircraftId, message: error.message })
            }
          >
            <Suspense fallback={null}>
              <AircraftModel aircraftId={aircraftId} />
            </Suspense>
          </ErrorBoundary>
        )}
        <OrbitControls
          makeDefault
          target={[0, 4, -29]}
          minDistance={3}
          maxDistance={400}
          maxPolarAngle={Math.PI * 0.495}
        />
      </Canvas>
      {failed ? (
        <p className="viewer-status viewer-status--error" role="alert">
          Could not load the 3D model. The aircraft data is still available.
        </p>
      ) : (
        <ModelProgress />
      )}
    </div>
  )
}

function ModelProgress() {
  const { active, progress } = useProgress()
  if (!active) return null
  return (
    <p className="viewer-status" role="status">
      Loading 3D model… {Math.round(progress)}%
    </p>
  )
}
