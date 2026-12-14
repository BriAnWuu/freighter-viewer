import { Html, Line } from '@react-three/drei'
import type { DimensionLine } from '../model/dimensions.ts'
import { formatValue } from '../ui/format.ts'

const COLOR = '#b3261e'
/** Length of the dots, and of the gaps, in the extension lines, in metres. */
const DOT = 0.4

/**
 * The dimension lines with their labels. They are drawn over the model, so
 * no part hides them, and stay on from every angle.
 */
export function DimensionsOverlay({
  lines,
}: {
  lines: readonly DimensionLine[]
}) {
  return lines.map((line) => (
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
        dashed
        dashSize={DOT}
        gapSize={DOT}
        color={COLOR}
        lineWidth={1}
        depthTest={false}
        transparent
        opacity={0.9}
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
