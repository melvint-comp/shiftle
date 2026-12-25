import type { Rota, ShiftType } from '../engine/types';
import { clock } from '../words';

const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/** A high sun, a setting sun or a moon, by the time the shift starts. */
function Sky({ start }: { start: ShiftType['start'] }) {
  if (start >= 18 * 60 || start < 4 * 60) return <path d="M19 14.500A8 8 0 0 1 9.500 5a8 8 0 1 0 9.500 9.500z" fill="currentColor" />;
  const setting = start >= 12 * 60;
  return (
    <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {setting
        ? <><path d="M7.500 16a4.500 4.500 0 0 1 9 0z" fill="currentColor" stroke="none" /><path d="M3 19.500h18" /></>
        : <circle cx="12" cy="12" r="4.500" fill="currentColor" stroke="none" />}
      {RAYS.filter((r) => !setting || r <= 90 || r >= 270).map((r) => (
        <path key={r} d="M12 2.500v2.500" transform={setting ? `translate(0 4) rotate(${r} 12 12)` : `rotate(${r} 12 12)`} />
      ))}
    </g>
  );
}

/** When each shift runs, in the same colours as the rota. */
export function Hours({ rota }: { rota: Rota }) {
  const from = Math.min(...rota.shifts.map((s) => s.start));
  const span = Math.max(...rota.shifts.map((s) => s.end)) - from;
  const label = rota.shifts.map((s) => `${s.name}, ${clock(s.start)} to ${clock(s.end)}`).join('. ');
  return (
    <div className="hours" role="img" aria-label={`Shift times: ${label}`}>
      {rota.shifts.map((s, i) => (
        <div
          key={s.id} className={`hour tone-${i % 5}`}
          style={{ animationDelay: `${i * 130}ms`, marginLeft: `${((s.start - from) / span) * 100}%`, width: `${((s.end - s.start) / span) * 100}%` }}
        >
          <svg viewBox="0 0 24 24" width="22" height="22"><Sky start={s.start} /></svg>
          <span><b>{s.name}</b><br />{clock(s.start)} to {clock(s.end)}</span>
        </div>
      ))}
    </div>
  );
}
