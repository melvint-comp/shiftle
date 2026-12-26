import { useEffect, useRef } from 'react';
import { MAX_PEOPLE, type PastedRow, applyPaste } from '../engine/paste';
import { mondayOf, newPerson } from '../engine/sample';
import type { Person, Rota } from '../engine/types';
import { type Notice, NoticeLine } from './Needs';
import { PasteBox, inWith } from './PasteBox';
import { DayButtons, NumberBox, ShiftTable } from './ShiftTable';

interface Props {
  rota: Rota;
  /** Opens at the shifts, for someone who wants to correct the numbers. */
  atShifts: boolean;
  notice: Notice | null;
  onNotice: (notice: Notice) => void;
  change: (rota: Rota) => void;
  onDelete: () => void;
  onDone: () => void;
}

/** The team, shifts and rules. Every change is saved straight away. */
export function Setup({ rota, atShifts, notice, onNotice, change, onDelete, onDone }: Props) {
  const added = useRef<string | null>(null);
  const isSample = rota.sampleNow !== undefined;
  const named = rota.skillName.trim();
  const skill = named.charAt(0).toUpperCase() + named.slice(1);
  const shifts = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (atShifts) shifts.current?.focus(); }, [atShifts]);

  const setPerson = (id: string, patch: Partial<Person>) =>
    change({ ...rota, people: rota.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const usePaste = (rows: PastedRow[]) => {
    onNotice({ text: inWith(rows), undo: () => change(rota) });
    change(applyPaste(rota, rows));
  };
  const addPerson = () => {
    const id = `p${Date.now().toString(36)}`;
    added.current = id;
    change({ ...rota, people: [...rota.people, newPerson(id, 'New person')], weeks: { ...rota.weeks, [id]: Array(7).fill(null) } });
  };
  const removePerson = (person: Person) => {
    if (!confirm(`Remove ${person.name} and their shifts from this rota?`)) return;
    const { [person.id]: _week, ...weeks } = rota.weeks;
    const { [person.id]: _away, ...away } = rota.away;
    change({ ...rota, people: rota.people.filter((p) => p.id !== person.id), weeks, away });
  };

  return (
    <section className="setup" aria-labelledby="setup-title">
      <h2 id="setup-title">Your team and rules</h2>
      <p>Changes save as you go, and stay in this browser. To change one shift, use its menu on the rota above.</p>

      {notice && <NoticeLine notice={notice} />}

      {!isSample && (
        <div className="block">
          <div>
            <h3>Bring in another week</h3>
            <p className="about">Anyone with the same name keeps their settings.</p>
          </div>
          <PasteBox shifts={rota.shifts} button="Replace the rota with this" onRows={usePaste} />
        </div>
      )}

      <div className="block">
        <h3>Rules</h3>
        <div className="fields">
          <label>Name of your workplace<input value={rota.place} maxLength={60} onChange={(e) => change({ ...rota, place: e.target.value })} /></label>
          <label>Week starting (clears who's away)<input type="date" value={rota.weekStart} disabled={isSample} onChange={(e) => e.target.value && change({ ...rota, away: {}, weekStart: mondayOf(new Date(`${e.target.value}T12:00`)) })} /></label>
          <label>A skill some shifts must have, if any<input value={rota.skillName} maxLength={40} placeholder="Such as first-aid trained" onChange={(e) => change({ ...rota, skillName: e.target.value })} /></label>
          <label>Least rest between shifts, in hours<NumberBox min={0} max={24} value={rota.minRestHours} onChange={(minRestHours) => change({ ...rota, minRestHours })} /></label>
          <label>Most days in a row<NumberBox min={1} max={7} value={rota.maxRunDays} onChange={(n) => change({ ...rota, maxRunDays: Math.round(n) })} /></label>
        </div>
        {named && !rota.shifts.some((s) => s.needSkilled) && <p className="about">Next, set how many {named} people each shift needs, and tick who they are.</p>}
      </div>

      <div className="block">
        <h3 ref={shifts} tabIndex={-1}>Shifts</h3>
        <div className="controls">
          <ShiftTable
            shifts={rota.shifts} skill={named}
            onChange={(shifts, staffing) => change({ ...rota, shifts, ...(staffing && { checkNeeds: undefined }) })}
          />
          {rota.checkNeeds ? (
            <div className="row">
              <p>These numbers and days are worked out from the rota above. Change any that are wrong.</p>
              <button type="button" className="quiet" onClick={() => change({ ...rota, checkNeeds: undefined })}>They're right</button>
            </div>
          ) : !isSample && (
            <button type="button" className="plain" onClick={() => change({ ...rota, checkNeeds: true })}>Work out the people and days from the rota above</button>
          )}
        </div>
      </div>

      <div className="block wide">
        <div>
          <h3>People</h3>
          <p className="about">Tick "Don't ask" for anyone who'd rather not be asked to cover. They'll never be suggested.</p>
        </div>
        <div className="scroll" tabIndex={0} role="region" aria-label="People">
          <table className="form">
            <thead><tr><th scope="col">Name</th>{named && <th scope="col">{skill}</th>}<th scope="col">No nights</th><th scope="col">Don't ask</th><th scope="col">Most hours a week</th><th scope="col">Days they can't work</th><td /></tr></thead>
            <tbody>
              {rota.people.map((p) => (
                <tr key={p.id}>
                  <td>
                    <input
                      aria-label="Name" value={p.name} maxLength={40}
                      ref={(el) => { if (el && added.current === p.id) { added.current = null; el.focus(); el.select(); } }}
                      onChange={(e) => setPerson(p.id, { name: e.target.value })} onBlur={() => !p.name.trim() && setPerson(p.id, { name: 'No name' })}
                    />
                  </td>
                  {named && <td><input aria-label={`${p.name} is ${named}`} type="checkbox" checked={p.skilled} onChange={(e) => setPerson(p.id, { skilled: e.target.checked })} /></td>}
                  <td><input aria-label={`${p.name} doesn't work nights`} type="checkbox" checked={p.noNights} onChange={(e) => setPerson(p.id, { noNights: e.target.checked })} /></td>
                  <td><input aria-label={`Don't ask ${p.name} to cover`} type="checkbox" checked={p.noAsks} onChange={(e) => setPerson(p.id, { noAsks: e.target.checked })} /></td>
                  <td><NumberBox label={`${p.name}, most hours a week`} min={0} max={80} value={p.maxHours} onChange={(maxHours) => setPerson(p.id, { maxHours })} /></td>
                  <td className="off">
                    <DayButtons on={p.off} label={(d) => `${p.name} can't work ${d}s`} onChange={(off) => setPerson(p.id, { off })} />
                  </td>
                  <td><button type="button" className="plain" onClick={() => removePerson(p)}>Remove<span className="sr"> {p.name}</span></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="quiet" disabled={rota.people.length >= MAX_PEOPLE} onClick={addPerson}>Add a person</button>
      </div>

      {!isSample && (
        <div className="block">
          <h3>Using a shared computer?</h3>
          <button type="button" className="quiet" onClick={onDelete}>Delete my rota from this browser</button>
        </div>
      )}
      <div className="finish">
        <button type="button" className="main" onClick={onDone}>Back to the rota</button>
      </div>
    </section>
  );
}
