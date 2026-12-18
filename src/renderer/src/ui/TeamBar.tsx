import { editor } from '../editor/Editor'
import { useEditor } from './useEditor'

// The Team Set bar over the editor: which driver (or endurance lineup) the livery shows, with
// quick switching between them. Names, numbers and flags are edited in place for every driver at
// once; a layer can be unlinked for the driver shown when it needs its own place. Team field
// makes the selected type (the user's own name rail or stack) a driver's name, flag or number.

export function TeamBar() {
  useEditor()
  const team = editor.doc?.team
  if (!team) return null
  const profiles = editor.teamProfiles()
  const shown = editor.teamProfileId
  const lineups = team.mode === 'lineups'
  const who = lineups ? 'car' : 'driver'
  const targets = editor.teamLinkTargets()
  const state = editor.teamUnlinkState(targets)
  const slots = editor.teamSlots()
  const slotTargets = editor.teamSlotTargets()
  const slot = editor.teamSlotOf(slotTargets)
  const setMode = async (mode: 'drivers' | 'lineups'): Promise<void> => {
    if (mode === team.mode) return
    await editor.setTeam({ ...team, mode })
    const first = editor.teamProfiles()[0]
    await editor.showTeamProfile(first?.id ?? null)
  }
  return (
    <div className="team-bar" onPointerDown={(e) => e.stopPropagation()}>
      <span className="team-bar-name" title="Team Set">
        {team.name.trim() || 'Team'}
      </span>
      {team.lineups.length > 0 && team.drivers.length > 0 && (
        <span className="seg">
          <button className={lineups ? '' : 'on'} title="One car for each driver" onClick={() => void setMode('drivers')}>
            Drivers
          </button>
          <button className={lineups ? 'on' : ''} title="Endurance lineups: up to six drivers in one car (LMU allows six)" onClick={() => void setMode('lineups')}>
            Lineups
          </button>
        </span>
      )}
      <button disabled={!profiles.length} title={`Previous ${who} (Alt+Left)`} onClick={() => void editor.stepTeamProfile(-1)}>
        ‹
      </button>
      <select value={shown ?? ''} onChange={(e) => void editor.showTeamProfile(e.target.value || null)} title={`The ${who} the livery shows`}>
        <option value="">Design (fields)</option>
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
      <button disabled={!profiles.length} title={`Next ${who} (Alt+Right)`} onClick={() => void editor.stepTeamProfile(1)}>
        ›
      </button>
      {shown && (
        <label
          className={targets.length ? '' : 'muted'}
          title={
            targets.length
              ? `Unlinked, the selected name, number or flag can be moved for this ${who} alone. Linked again, it goes back to where the others have it.`
              : 'Select a name, number or flag layer (or its group) to unlink it for this ' + who
          }
        >
          <input
            type="checkbox"
            disabled={!targets.length}
            checked={state === 'all'}
            ref={(el) => {
              if (el) el.indeterminate = state === 'some'
            }}
            onChange={(e) => editor.setTeamUnlinked(e.target.checked, targets)}
          />
          Unlink for this {who}
        </label>
      )}
      <select
        value={slot}
        disabled={!slotTargets.length}
        title={slotTargets.length ? `Which driver's name or flag, or the number, the selected type shows for every ${who}` : 'Select a type layer (or a group of them) on the car to make it a team field'}
        onChange={(e) => e.target.value && void editor.useForTeam(e.target.value)}
      >
        <option value="">{slotTargets.length ? 'Team field...' : 'Team field'}</option>
        {slots.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      <button title="Drivers, numbers, flags, lineups and export" onClick={() => void editor.command('roster')}>
        Team...
      </button>
    </div>
  )
}
