import { useEffect, useState } from 'react';
import { DAY, DAY_NAMES } from '../engine/rules';
import type { ShiftType } from '../engine/types';
import { clock } from '../words';

const toMinutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};

/** A number box you can clear and retype. It takes effect once the value makes sense. */
export function NumberBox({ value, min, max, label, onChange }: { value: number; min: number; max: number; label?: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <input
      type="number" inputMode="decimal" min={min} max={max} aria-label={label} value={text}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== '' && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

/** Seven small buttons, one for each day, that can each be on or off. */
export function DayButtons({ on, label, onChange }: { on: number[]; label: (day: string) => string; onChange: (days: number[]) => void }) {
  return DAY_NAMES.map((d, i) => (
    <button
      type="button" key={d} aria-pressed={on.includes(i)} aria-label={`${d.slice(0, 2)}: ${label(d)}`}
      onClick={() => onChange(on.includes(i) ? on.filter((x) => x !== i) : [...on, i].sort())}
    >
      {d.slice(0, 2)}
    </button>
  ));
}

interface Props {
  shifts: ShiftType[];
  skill: string;
  /** Leaves out how many people are needed, for when that's still to be worked out. */
  timesOnly?: boolean;
  /** `staffing` is true when the change is to who's needed, not to a name or a time. */
  onChange: (shifts: ShiftType[], staffing: boolean) => void;
}

/** What each shift is called, when it runs and who it needs. */
export function ShiftTable({ shifts, skill, timesOnly, onChange }: Props) {
  const set = (id: string, patch: Partial<ShiftType>, staffing = false) =>
    onChange(shifts.map((s) => {
      if (s.id !== id) return s;
      const next = { ...s, ...patch };
      if (next.end <= next.start) next.end += DAY;
      if (next.end - next.start > DAY) next.end -= DAY;
      next.needSkilled = Math.min(next.needSkilled, next.need);
      return next;
    }), staffing);

  return (
    <div className="scroll" tabIndex={0} role="region" aria-label="Shifts">
      <table className="form">
        <thead>
          <tr>
            <th scope="col">Name</th><th scope="col">Code</th><th scope="col">Starts</th><th scope="col">Ends</th>
            {!timesOnly && <><th scope="col">People needed</th>{skill && <th scope="col">Of those, {skill}</th>}<th scope="col">Days it runs</th></>}
          </tr>
        </thead>
        <tbody>
          {shifts.map((s) => (
            <tr key={s.id}>
              <td><input aria-label="Shift name" value={s.name} maxLength={12} onChange={(e) => set(s.id, { name: e.target.value })} onBlur={() => !s.name.trim() && set(s.id, { name: s.code || 'Shift' })} /></td>
              <td><input aria-label={`${s.name} code`} value={s.code} maxLength={4} size={4} onChange={(e) => set(s.id, { code: e.target.value })} /></td>
              <td><input aria-label={`${s.name} starts`} type="time" value={clock(s.start)} onChange={(e) => e.target.value && set(s.id, { start: toMinutes(e.target.value), end: s.end % DAY })} /></td>
              <td><input aria-label={`${s.name} ends`} type="time" value={clock(s.end)} onChange={(e) => e.target.value && set(s.id, { end: toMinutes(e.target.value) })} /></td>
              {!timesOnly && (
                <>
                  <td><NumberBox label={`${s.name}, people needed`} min={0} max={30} value={s.need} onChange={(n) => set(s.id, { need: Math.round(n) }, true)} /></td>
                  {skill && <td><NumberBox label={`${s.name}, ${skill} people needed`} min={0} max={s.need} value={s.needSkilled} onChange={(n) => set(s.id, { needSkilled: Math.round(n) }, true)} /></td>}
                  <td className="off"><DayButtons on={s.days ?? [0, 1, 2, 3, 4, 5, 6]} label={(d) => `${s.name} runs on ${d}s`} onChange={(days) => set(s.id, { days }, true)} /></td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
