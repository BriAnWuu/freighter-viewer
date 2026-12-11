import { useViewer } from '../state/store.ts'

/** One drop-down per option group of the loaded aircraft, e.g. the engine. */
export function OptionsControl() {
  const groups = useViewer((s) => s.bundle?.aircraft.options)
  const options = useViewer((s) => s.options)
  const setOption = useViewer((s) => s.setOption)

  if (!groups?.length) return null
  return (
    <div className="options-control">
      {groups.map((group) => (
        <label key={group.id}>
          {group.label}{' '}
          <select
            value={options[group.id]}
            onChange={(e) => setOption(group.id, e.target.value)}
          >
            {group.choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  )
}
