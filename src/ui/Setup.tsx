import { useEffect, useRef, useState } from 'react';
import { MAX_PEOPLE, applyPaste, parsePaste } from '../engine/paste';
import { DAY, DAY_NAMES } from '../engine/rules';
import { emptyRota, mondayOf, newPerson } from '../engine/sample';
import type { Person, Rota, ShiftType } from '../engine/types';
import { clock, listNames } from '../words';

const toMinutes = (value: string) => {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
};

/** A number box you can clear and retype. It takes effect once the value makes sense. */
function NumberBox({ value, min, max, label, onChange }: { value: number; min: number; max: number; label?: string; onChange: (n: number) => void }) {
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

/** The team, shifts and rules. Every change is saved straight away. */
export function Setup({ rota, change, onDelete, onDone }: { rota: Rota; change: (rota: Rota) => void; onDelete: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [replaced, setReplaced] = useState<{ before: Rota; text: string } | null>(null);
  const added = useRef<string | null>(null);
  const isSample = rota.sampleNow !== undefined;
  const skill = rota.skillName.charAt(0).toUpperCase() + rota.skillName.slice(1);

  const setPerson = (id: string, patch: Partial<Person>) =>
    change({ ...rota, people: rota.people.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  const setShift = (id: string, patch: Partial<ShiftType>) =>
    change({
      ...rota,
      shifts: rota.shifts.map((s) => {
        if (s.id !== id) return s;
        const next = { ...s, ...patch };
        if (next.end <= next.start) next.end += DAY;
        if (next.end - next.start > DAY) next.end -= DAY;
        next.needSkilled = Math.min(next.needSkilled, next.need);
        return next;
      }),
    });

  const usePaste = () => {
    const parsed = parsePaste(text, rota.shifts);
    setProblems(parsed.problems);
    if (parsed.problems.length) return;
    const count = parsed.rows.length === 1 ? '1 person' : `${parsed.rows.length} people`;
    setReplaced({ before: rota, text: `Your rota is in, with ${count}. Next, tick who is ${rota.skillName} in the list below.` });
    change(applyPaste(isSample ? { ...emptyRota(rota), people: [] } : rota, parsed.rows));
    setText('');
  };
  const startEmpty = () => {
    setProblems([]);
    setReplaced({ before: rota, text: 'You have an empty rota. Add your team below, then choose their shifts above.' });
    change(emptyRota(rota));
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

      <div className="block">
        <div>
          <h3>Bring in a rota</h3>
          <label className="about" htmlFor="paste">
            Copy it from your spreadsheet and paste it here: names first, then Monday to Sunday. Use {listNames(rota.shifts.map((s) => `${s.code} for ${s.name.toLowerCase()}`))}. Leave days off blank, and put "away" for leave or sickness so nobody asks them to cover.
          </label>
        </div>
        <div className="controls">
          <textarea id="paste" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Sam\tE\tE\tL\t\taway\tN\tN'} />
          <div className="row">
            <button type="button" className="main" disabled={!text.trim()} onClick={usePaste}>Replace the rota with this</button>
            <button type="button" className="quiet" onClick={startEmpty}>Start with an empty one</button>
          </div>
          {problems.length > 0 && (
            <div className="warn" role="alert">
              <p>Your rota hasn't changed. Fix {problems.length === 1 ? 'this' : 'these'} and try again:</p>
              <ul>{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}{problems.length > 6 && <li>And {problems.length - 6} more.</li>}</ul>
            </div>
          )}
          {replaced && (
            <p className="ok" role="status">
              {replaced.text} <button type="button" className="plain" onClick={() => { change(replaced.before); setReplaced(null); }}>Undo</button>
            </p>
          )}
        </div>
      </div>

      <div className="block">
        <h3>Rules</h3>
        <div className="fields">
          <label>Name of your workplace<input value={rota.place} maxLength={60} onChange={(e) => change({ ...rota, place: e.target.value })} onBlur={() => !rota.place.trim() && change({ ...rota, place: 'Our team' })} /></label>
          <label>Week starting (clears who's away)<input type="date" value={rota.weekStart} disabled={isSample} onChange={(e) => e.target.value && change({ ...rota, away: {}, weekStart: mondayOf(new Date(`${e.target.value}T12:00`)) })} /></label>
          <label>A skill some shifts must have<input value={rota.skillName} maxLength={40} onChange={(e) => change({ ...rota, skillName: e.target.value })} onBlur={() => !rota.skillName.trim() && change({ ...rota, skillName: 'trained' })} /></label>
          <label>Least rest between shifts, in hours<NumberBox min={0} max={24} value={rota.minRestHours} onChange={(minRestHours) => change({ ...rota, minRestHours })} /></label>
          <label>Most days in a row<NumberBox min={1} max={7} value={rota.maxRunDays} onChange={(n) => change({ ...rota, maxRunDays: Math.round(n) })} /></label>
        </div>
      </div>

      <div className="block">
        <h3>Shifts</h3>
        <div className="scroll" tabIndex={0} role="region" aria-label="Shifts">
          <table className="form">
            <thead><tr><th scope="col">Name</th><th scope="col">Code</th><th scope="col">Starts</th><th scope="col">Ends</th><th scope="col">People needed</th><th scope="col">Of those, {rota.skillName}</th></tr></thead>
            <tbody>
              {rota.shifts.map((s) => (
                <tr key={s.id}>
                  <td><input aria-label="Shift name" value={s.name} maxLength={12} onChange={(e) => setShift(s.id, { name: e.target.value })} onBlur={() => !s.name.trim() && setShift(s.id, { name: s.code || 'Shift' })} /></td>
                  <td><input aria-label={`${s.name} code`} value={s.code} maxLength={4} size={4} onChange={(e) => setShift(s.id, { code: e.target.value })} /></td>
                  <td><input aria-label={`${s.name} starts`} type="time" value={clock(s.start)} onChange={(e) => e.target.value && setShift(s.id, { start: toMinutes(e.target.value), end: s.end % DAY })} /></td>
                  <td><input aria-label={`${s.name} ends`} type="time" value={clock(s.end)} onChange={(e) => e.target.value && setShift(s.id, { end: toMinutes(e.target.value) })} /></td>
                  <td><NumberBox label={`${s.name}, people needed`} min={0} max={30} value={s.need} onChange={(n) => setShift(s.id, { need: Math.round(n) })} /></td>
                  <td><NumberBox label={`${s.name}, ${rota.skillName} people needed`} min={0} max={s.need} value={s.needSkilled} onChange={(n) => setShift(s.id, { needSkilled: Math.round(n) })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="block wide">
        <div>
          <h3>People</h3>
          <p className="about">Tick "Don't ask" for anyone who'd rather not be asked to cover. They'll never be suggested.</p>
        </div>
        <div className="scroll" tabIndex={0} role="region" aria-label="People">
          <table className="form">
            <thead><tr><th scope="col">Name</th><th scope="col">{skill}</th><th scope="col">No nights</th><th scope="col">Don't ask</th><th scope="col">Most hours a week</th><th scope="col">Days they can't work</th><td /></tr></thead>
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
                  <td><input aria-label={`${p.name} is ${rota.skillName}`} type="checkbox" checked={p.skilled} onChange={(e) => setPerson(p.id, { skilled: e.target.checked })} /></td>
                  <td><input aria-label={`${p.name} doesn't work nights`} type="checkbox" checked={p.noNights} onChange={(e) => setPerson(p.id, { noNights: e.target.checked })} /></td>
                  <td><input aria-label={`Don't ask ${p.name} to cover`} type="checkbox" checked={p.noAsks} onChange={(e) => setPerson(p.id, { noAsks: e.target.checked })} /></td>
                  <td><NumberBox label={`${p.name}, most hours a week`} min={0} max={80} value={p.maxHours} onChange={(maxHours) => setPerson(p.id, { maxHours })} /></td>
                  <td className="off">
                    {DAY_NAMES.map((d, i) => (
                      <button
                        type="button" key={d} aria-pressed={p.off.includes(i)} aria-label={`${d.slice(0, 2)}: ${p.name} can't work ${d}s`}
                        onClick={() => setPerson(p.id, { off: p.off.includes(i) ? p.off.filter((x) => x !== i) : [...p.off, i] })}
                      >
                        {d.slice(0, 2)}
                      </button>
                    ))}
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
