import { Html, Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useState } from 'react'
import { Vector3 } from 'three'
import { isReadable, type DimensionLine } from '../model/dimensions.ts'
import { formatValue } from '../ui/format.ts'

const COLOR = '#b3261e'

const readableFrom = (lines: readonly DimensionLine[], camera: Vector3) =>
  lines
    .filter((l) => isReadable(l, camera.clone().sub(l.label)))
    .map((l) => l.id)
    .join(' ')

/**
 * The dimension lines with their labels. They are drawn over the model, so
 * no part hides them; lines seen nearly end-on are left out.
 */
export function DimensionsOverlay({
  lines,
}: {
  lines: readonly DimensionLine[]
}) {
  // A string, so React skips the render while the set stays the same.
  const [readable, setReadable] = useState('')
  useFrame(({ camera }) => setReadable(readableFrom(lines, camera.position)))
  const shown = new Set(readable.split(' '))

  return lines
    .filter((line) => shown.has(line.id))
    .map((line) => (
      <group key={line.id}>
        <Line
          points={[line.from, line.to]}
          color={COLOR}
          lineWidth={2}
          depthTest={false}
          transparent
          renderOrder={10}
        />
        <Line
          points={line.extensions.flat()}
          segments
          color={COLOR}
          lineWidth={1}
          depthTest={false}
          transparent
          opacity={0.6}
          renderOrder={10}
        />
        <Html
          position={line.label}
          center
          pointerEvents="none"
          zIndexRange={[0, 0]}
        >
          <DimensionLabel line={line} />
        </Html>
      </group>
    ))
}

export function DimensionLabel({ line }: { line: DimensionLine }) {
  const { name, spec } = line
  return (
    <div className="dimension-label">
      {name}{' '}
      <strong>
        {spec.confidence === 'estimated' && '≈ '}
        {formatValue(spec)}
      </strong>
      {spec.condition && <small>{spec.condition}</small>}
    </div>
  )
}
