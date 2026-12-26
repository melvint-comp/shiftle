import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DAY_NAMES, gains, gives, shiftOf, slotStart } from '../engine/rules';
import type { Absence, Ask, Rota } from '../engine/types';
import { shortDate } from '../words';

interface Props {
  rota: Rota;
  now: number;
  editing: boolean;
  absence?: Absence;
  asks: Ask[];
  /** How many of the asks, from the start, have been agreed. */
  agreed: number;
  onPick: (personId: string, day: number) => void;
  onEdit: (personId: string, day: number, shiftId: string | null) => void;
}

const cellId = (personId: string, day: number) => `${personId}:${day}`;

/** The line that joins the empty shift to each person who moves, in the order the plan was built. */
function Chain({ absence, asks, agreed, frame }: { absence: Absence; asks: Ask[]; agreed: number; frame: React.RefObject<HTMLDivElement | null> }) {
  const [paths, setPaths] = useState<{ d: string; step: number }[]>([]);
  const [marks, setMarks] = useState<{ x: number; y: number; step: number }[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => {
      const table = el.querySelector('table')!;
      const origin = table.getBoundingClientRect();
      const at = (id: string) => {
        const box = el.querySelector(`[data-cell="${CSS.escape(id)}"]`)?.getBoundingClientRect();
        // Join strips near their right-hand end, clear of the shift name.
        return box && {
          x: box.right - origin.left - 13, y: box.top - origin.top + box.height / 2,
          left: box.left - origin.left, right: box.right - origin.left, bottom: box.bottom - origin.top,
        };
      };
      // Where each empty place is: first the absent person's shifts, then each shift someone moves out of.
      const holes = absence.days.map((day) => ({ day, id: cellId(absence.personId, day) }));
      const next: { d: string; step: number }[] = [];
      const ends: { x: number; y: number; step: number }[] = [];
      for (const [step, ask] of asks.entries()) {
        const taken = gains(ask).map((s) => s.day);
        for (const day of taken) {
          const i = holes.findIndex((h) => h.day === day);
          const from = at(holes[i === -1 ? 0 : i]?.id ?? cellId(absence.personId, absence.days[0]));
          if (i !== -1) holes.splice(i, 1);
          const to = at(cellId(ask.personId, day));
          if (to) ends.push({ x: to.x, y: to.y, step });
          if (from && to) {
            const bend = Math.min(26, Math.abs(to.y - from.y) / 3 + 8);
            next.push({ step, d: `M${from.x} ${from.y} C${from.x + bend} ${from.y} ${to.x + bend} ${to.y} ${to.x} ${to.y}` });
          }
        }
        for (const { day } of gives(ask)) {
          // Join it to the nearest shift they're taking on.
          const near = taken.reduce((a, b) => (Math.abs(b - day) < Math.abs(a - day) ? b : a));
          const to = at(cellId(ask.personId, near));
          const left = at(cellId(ask.personId, day));
          if (to && left && day !== near) {
            const back = left.x < to.x;
            if (Math.abs(day - near) === 1) {
              // Next to each other, so a short bridge between the strips is enough.
              next.push({ step: step + 0.5, d: back ? `M${to.left} ${to.y} L${left.right} ${to.y}` : `M${to.right} ${to.y} L${left.left} ${to.y}` });
            } else {
              // Run under the row, from one strip to the other, so neither name looks crossed out.
              const [a, b] = back ? [to.left + 6, left.right - 9] : [to.right - 6, left.left + 9];
              const low = to.bottom;
              next.push({ step: step + 0.5, d: `M${a} ${low} C${a} ${low + 6} ${b} ${low + 6} ${b} ${low}` });
            }
          }
          holes.push({ day, id: cellId(ask.personId, day) });
        }
      }
      setPaths(next);
      setMarks(ends);
      setSize({ w: table.offsetWidth, h: table.offsetHeight });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [absence, asks, frame]);

  return (
    <svg className="chain" width={size.w} height={size.h} aria-hidden="true">
      {paths.map(({ d, step }) => (
        <path key={d} d={d} pathLength={1} style={{ animationDelay: `${step * 260}ms` }} />
      ))}
      {marks.map(({ x, y, step: i }) => (
        // A new key when someone says yes, so their number pops as it turns green.
        <g key={`${x} ${y} ${i < agreed}`} style={{ animationDelay: i < agreed ? '0ms' : `${i * 260 + 200}ms` }}>
          <circle cx={x} cy={y} r={11} className={i < agreed ? 'agreed' : undefined} />
          <text x={x} y={y}>{i + 1}</text>
        </g>
      ))}
    </svg>
  );
}

export function Board({ rota, now, editing, absence, asks, agreed, onPick, onEdit }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  // On a narrow screen, bring the day that matters into view: the missed shift, or else today.
  const focusDay = absence?.days[0] ?? Math.min(6, Math.max(0, Math.floor(now / 1440)));
  useEffect(() => {
    const el = frame.current;
    const head = el?.querySelectorAll('thead th')[focusDay + 1];
    if (!el || !head || el.scrollWidth <= el.clientWidth) return;
    const names = el.querySelector('thead th')!.getBoundingClientRect().width;
    const offset = head.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    // Leave the day before in view too, because swaps often come from it.
    el.scrollTo({ left: offset - names - head.getBoundingClientRect().width });
  }, [focusDay]);

  const tone = (shiftId: string) => `tone-${rota.shifts.findIndex((s) => s.id === shiftId) % 5}`;

  const cell = (personId: string, name: string, day: number) => {
    const shiftId = rota.weeks[personId][day];
    const isAway = !shiftId && rota.away[personId]?.includes(day);
    if (editing) {
      return (
        <select
          className={`strip ${shiftId ? tone(shiftId) : 'free'}`}
          aria-label={`${name}, ${DAY_NAMES[day]}`}
          value={shiftId ?? (isAway ? 'away' : '')}
          onChange={(e) => onEdit(personId, day, e.target.value || null)}
        >
          <option value="">Off</option>
          <option value="away">Away</option>
          {rota.shifts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      );
    }
    const mine = asks.filter((a) => a.personId === personId);
    const joining = mine.flatMap(gains).find((s) => s.day === day);
    const leaving = mine.flatMap(gives).some((s) => s.day === day);
    const gone = absence?.personId === personId && absence.days.includes(day);
    if (joining) {
      const s = shiftOf(rota, joining.shiftId);
      return <span className={`strip joining ${tone(s.id)}`} data-cell={cellId(personId, day)}>{s.name}<span className="sr"> (new)</span></span>;
    }
    if (!shiftId) return <span className="strip free" data-cell={cellId(personId, day)}>{isAway ? 'Away' : <span className="sr">Off</span>}</span>;
    const s = shiftOf(rota, shiftId);
    if (gone || leaving) {
      return (
        <span className={`strip ${gone ? 'gone' : 'leaving'}`} data-cell={cellId(personId, day)}>
          <s>{s.name}</s><span className="sr">{gone ? " (can't work)" : ' (moving out)'}</span>
        </span>
      );
    }
    const past = slotStart(rota, { day, shiftId }) <= now;
    return (
      <button
        type="button" className={`strip ${tone(shiftId)}`} data-cell={cellId(personId, day)} disabled={past}
        title={past ? 'This shift has already started' : `Find cover for ${name}`}
        aria-label={`${s.name}, ${name}, ${DAY_NAMES[day]}${past ? ', already started' : '. Find cover'}`}
        onClick={() => onPick(personId, day)}
      >
        {s.name}
      </button>
    );
  };

  return (
    <div className={absence && asks.length ? 'board planning' : 'board'} ref={frame} tabIndex={0} role="region" aria-label="This week's rota">
      <div className="board-inner">
        <table>
          <thead>
            <tr>
              <th scope="col"><span className="sr">Name</span></th>
              {DAY_NAMES.map((d, i) => (
                <th scope="col" key={d} {...(i === Math.floor(now / 1440) && { className: 'today', 'aria-current': 'date' as const })}>
                  <abbr title={d}>{d.slice(0, 3)}</abbr> <span className="date">{shortDate(rota, i)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rota.people.map((p) => (
              <tr key={p.id} className={absence && (absence.personId === p.id || asks.some((a) => a.personId === p.id)) ? 'involved' : ''}>
                <th scope="row">
                  {p.name}
                  {p.skilled && rota.skillName.trim() && <span className="skill" title={`${p.name} is ${rota.skillName}`}><span className="sr">, {rota.skillName}</span></span>}
                </th>
                {DAY_NAMES.map((d, day) => <td key={d}>{cell(p.id, p.name, day)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {absence && !editing && <Chain absence={absence} asks={asks} agreed={agreed} frame={frame} />}
      </div>
    </div>
  );
}
