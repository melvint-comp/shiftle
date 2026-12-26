import { useEffect, useRef, useState } from 'react';
import { applyPaste } from '../engine/paste';
import { blankRota, newPerson } from '../engine/sample';
import type { Rota } from '../engine/types';
import { PasteBox, inWith } from './PasteBox';
import { ShiftTable } from './ShiftTable';

/** What was pasted last, so that undoing it puts the text back in the box. */
export interface Draft {
  rota: Rota;
  text: string;
}

interface Props {
  draft: Draft | null;
  onUse: (rota: Rota, said: string, draft: Draft) => void;
  onEmpty: (rota: Rota) => void;
  onExample: () => void;
}

/** The start of a manager's own rota: one choice, and then one box. The rota itself stays out of the way until there is one. */
export function NewRota({ draft, onUse, onEmpty, onExample }: Props) {
  const [rota, setRota] = useState(() => draft?.rota ?? blankRota());
  const [pasting, setPasting] = useState(Boolean(draft));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!pasting) heading.current?.focus(); }, [pasting]);

  if (!pasting) {
    const startEmpty = () => {
      const first = newPerson(`p${Date.now().toString(36)}`, 'First person');
      onEmpty({ ...rota, people: [first], weeks: { [first.id]: Array(7).fill(null) } });
    };
    return (
      <section className="setup" aria-labelledby="new-title">
        <h2 id="new-title" ref={heading} tabIndex={-1}>How would you like to start?</h2>
        <p>There's no sign-up. Your rota stays in this browser, and you can go back to the example whenever you like.</p>
        <div className="starts">
          <button type="button" className="start first" onClick={() => setPasting(true)}>
            <span>Paste a rota</span> Copy this week from a spreadsheet. The quickest way to try it with your own team.
          </button>
          <button type="button" className="start" onClick={startEmpty}>
            <span>Start empty</span> Add your team by hand, then choose their shifts.
          </button>
          <button type="button" className="start" onClick={onExample}>
            <span>Edit the example</span> Change people, shifts and rules at Larkfield House to see what happens.
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="setup" aria-labelledby="new-title">
      <h2 id="new-title">Paste your rota</h2>
      <div className="block">
        <div>
          <h3>This week</h3>
          <p className="about">The next step works out how many people each shift needs, and asks if that's right.</p>
        </div>
        <PasteBox
          shifts={rota.shifts} button="Use this rota" start={draft?.text} autoFocus
          onRows={(rows, text) => onUse(applyPaste(rota, rows), inWith(rows), { rota, text })}
        />
      </div>
      <div className="block">
        <div>
          <h3>Your shift times</h3>
          <p className="about">Rest between shifts is worked out from these, so change any that are different where you work.</p>
        </div>
        <ShiftTable shifts={rota.shifts} skill="" timesOnly onChange={(shifts) => setRota({ ...rota, shifts })} />
      </div>
      <div className="finish">
        <button type="button" className="quiet" onClick={() => setPasting(false)}>Start another way</button>
      </div>
    </section>
  );
}
