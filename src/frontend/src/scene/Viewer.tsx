import { Grid, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'

/** 3D view. Units are metres in the ADR 0005 frame (+Y up, +Z toward the nose). */
export function Viewer() {
  return (
    <div className="viewer">
      <Canvas
        camera={{ position: [40, 25, 10], fov: 45, near: 0.1, far: 1000 }}
      >
        <ambientLight intensity={0.6} />
        <directionalLight position={[30, 50, 20]} intensity={1.2} />
        <Grid
          args={[120, 120]}
          cellSize={1}
          sectionSize={10}
          position={[0, 0, -30]}
          infiniteGrid
          fadeDistance={150}
        />
        <OrbitControls target={[0, 3, -30]} makeDefault />
      </Canvas>
    </div>
  )
}
