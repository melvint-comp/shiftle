import { useEffect, useRef } from 'react';
import type { Rota } from '../engine/types';
import { DAY_NAMES } from '../engine/rules';
import { clock, dateOf, listDays, listNames } from '../words';

export interface Notice {
  text: string;
  undo: () => void;
}
export const NoticeLine = ({ notice }: { notice: Notice }) => (
  <p className="ok" role="status">{notice.text} <button type="button" className="plain" onClick={notice.undo}>Undo</button></p>
);

const running = (rota: Rota) => rota.shifts.filter((s) => s.days?.length !== 0);

/** "1 on the early, 1 on the late and 1 on the night" */
export const guessInWords = (rota: Rota) => listNames(running(rota).map((s) => `${s.need} on the ${s.name.toLowerCase()}`));

/** Asks the manager to agree the staffing worked out from their rota, before anything relies on it. */
export function Needs({ rota, notice, onYes, onChange }: { rota: Rota; notice: Notice | null; onYes: () => void; onChange: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (notice) heading.current?.focus({ preventScroll: true }); }, [notice]);
  const shifts = running(rota);
  const unused = rota.shifts.filter((s) => s.days?.length === 0);
  const hours = new Set(rota.people.map((p) => p.maxHours));
  const monday = dateOf(rota, 0);

  return (
    <section className="panel" aria-labelledby="needs-title">
      {notice && <NoticeLine notice={notice} />}
      {shifts.length ? (
        <>
          <h2 id="needs-title" ref={heading} tabIndex={-1}>It looks like you need this many people. Is that right?</h2>
          <p>It's the fewest you have on each shift, on any day it runs.</p>
          <ul className="needs">
            {shifts.map((s) => (
              <li key={s.id}>
                <b>{s.name}</b> <b>{s.need === 1 ? '1 person' : `${s.need} people`}</b>
                <span>{clock(s.start)} to {clock(s.end)}</span> <span>{s.days!.length === 7 ? 'Every day' : listDays(s.days!)}</span>
              </li>
            ))}
          </ul>
          <p className="note">
            {unused.length > 0 && `Nobody is on a ${listNames(unused.map((s) => s.name.toLowerCase()))}, so ${unused.length === 1 ? "it's" : "they're"} left out. `}
            It also assumes {listNames([`${rota.minRestHours} hours' rest between shifts`, `at most ${rota.maxRunDays} days in a row`, ...(hours.size === 1 ? [`up to ${[...hours][0]} hours a week each`] : [])])}. The week starts on {DAY_NAMES[0]} {monday.getDate()} {monday.toLocaleDateString('en-GB', { month: 'long' })}.
          </p>
          <div className="row">
            <button type="button" className="main" onClick={onYes}>Yes, that's right</button>
            <button type="button" className="quiet" onClick={onChange}>Change it</button>
          </div>
        </>
      ) : (
        <>
          <h2 id="needs-title" ref={heading} tabIndex={-1}>Nobody has a shift yet</h2>
          <p>Add your team and choose their shifts, then come back here.</p>
          <button type="button" className="main" onClick={onChange}>Edit your rota</button>
        </>
      )}
    </section>
  );
}
