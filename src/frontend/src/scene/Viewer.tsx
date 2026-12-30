import { Grid, OrbitControls, useProgress } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Suspense, useRef, useState } from 'react'
import { VIEW_FOV, VIEW_NEAR } from '../model/camera.ts'
import { CLICK_SLOP } from '../model/pick.ts'
import { useViewer } from '../state/store.ts'
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx'
import { DimensionsToggle } from '../ui/DimensionsToggle.tsx'
import { DoorsControl } from '../ui/DoorsControl.tsx'
import { ExplodeControl } from '../ui/ExplodeControl.tsx'
import { SectionControl } from '../ui/SectionControl.tsx'
import { ViewPresets } from '../ui/ViewPresets.tsx'
import { VisibilityToolbar } from '../ui/VisibilityControls.tsx'
import { AircraftModel } from './AircraftModel.tsx'

/**
 * How far the floor grid is drawn below the wheels, in metres, so the aircraft
 * stands clear of it and the belly can be seen. The floor moves rather than the
 * model, which keeps the ADR 0005 frame (y = 0 is the ground the wheels stand
 * on) for dimensions, views and picking. The grid is one-sided: from under it,
 * it disappears and leaves the belly in plain view.
 */
const FLOOR_DROP = 12

/**
 * Orbit control panning moves by a share of the distance to the target. In an
 * interior view the target is a hand's breadth ahead (model/interior.ts), so
 * panning is sped up to move about as far as it does outside.
 */
const INTERIOR_PAN_SPEED = 120

/**
 * 3D view. Units are metres in the ADR 0005 frame (+Y up, +Z toward the nose).
 *
 * The canvas throws when the browser cannot start WebGL (no GPU, WebGL turned
 * off, context limit reached). The boundary keeps that to this panel: the
 * header, options and data stay usable.
 */
export function Viewer() {
  return (
    <div className="viewer">
      <ErrorBoundary fallback={<ViewerUnavailable />}>
        <Scene />
      </ErrorBoundary>
    </div>
  )
}

function ViewerUnavailable() {
  return (
    <div className="viewer-unavailable" role="alert">
      <p>
        <strong>The 3D view could not start.</strong> This browser could not
        create a WebGL context. It may be turned off, or no graphics
        acceleration may be available.
      </p>
      <p>The aircraft data above is still available.</p>
    </div>
  )
}

function Scene() {
  const aircraftId = useViewer((s) =>
    s.status === 'ready' ? (s.bundle?.aircraft.id ?? null) : null,
  )
  const [modelError, setModelError] = useState<{
    aircraftId: string
    message: string
  } | null>(null)
  const failed = modelError !== null && modelError.aircraftId === aircraftId
  const select = useViewer((s) => s.select)
  const hover = useViewer((s) => s.hover)
  const inside = useViewer((s) => s.inside !== null)
  const pressedAt = useRef<{ x: number; y: number } | null>(null)

  // A click on empty space clears the selection; the end of an orbit or pan
  // drag, or a right click, does not.
  const onPointerMissed = (e: MouseEvent) => {
    const from = pressedAt.current
    const dragged =
      from !== null &&
      Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_SLOP
    if (e.type === 'click' && !dragged) select(null)
  }

  return (
    <>
      <Canvas
        camera={{
          position: [60, 30, 30],
          fov: VIEW_FOV,
          near: VIEW_NEAR,
          far: 2000,
        }}
        // The section view clips the model's materials, not the whole scene.
        onCreated={({ gl }) => {
          gl.localClippingEnabled = true
        }}
        onPointerDown={(e) => {
          pressedAt.current = { x: e.clientX, y: e.clientY }
        }}
        onPointerMissed={onPointerMissed}
        onPointerLeave={() => hover(null)}
      >
        <color attach="background" args={['#e9eaec']} />
        <hemisphereLight args={['#ffffff', '#8a8780', 1.4]} />
        <directionalLight position={[40, 70, 50]} intensity={1.8} />
        <directionalLight position={[-50, 30, -40]} intensity={0.5} />
        {/* From below, so the belly can be read. */}
        <directionalLight position={[5, -60, 5]} intensity={0.6} />
        <Grid
          args={[200, 200]}
          cellSize={1}
          sectionSize={10}
          position={[0, -FLOOR_DROP, -30]}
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
        {/* Inside a deck the camera turns about a point just ahead of it,
            scrolling walks instead of zooming, and panning moves level. */}
        <OrbitControls
          makeDefault
          target={[0, 4, -29]}
          minDistance={inside ? 0 : 3}
          maxDistance={400}
          enableZoom={!inside}
          screenSpacePanning={!inside}
          panSpeed={inside ? INTERIOR_PAN_SPEED : 1}
          rotateSpeed={inside ? 0.5 : 1}
        />
      </Canvas>
      {failed ? (
        <p className="viewer-status viewer-status--error" role="alert">
          Could not load the 3D model. The aircraft data is still available.
        </p>
      ) : (
        <>
          <ModelProgress />
          {aircraftId && (
            <div className="view-controls">
              <ViewPresets />
              <VisibilityToolbar />
              <ExplodeControl />
              <DoorsControl />
              <SectionControl />
              <DimensionsToggle />
            </div>
          )}
        </>
      )}
    </>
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
