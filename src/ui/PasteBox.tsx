import { useEffect, useRef, useState } from 'react';
import { type PastedRow, parsePaste } from '../engine/paste';
import type { ShiftType } from '../engine/types';
import { listNames } from '../words';

interface Props {
  shifts: ShiftType[];
  /** What to call the button, because it does something different the second time. */
  button: string;
  start?: string;
  autoFocus?: boolean;
  onRows: (rows: PastedRow[], text: string) => void;
}

/** Takes rows copied from a spreadsheet. If anything can't be read, it says what, and nothing changes. */
export function PasteBox({ shifts, button, start = '', autoFocus, onRows }: Props) {
  const [text, setText] = useState(start);
  const [problems, setProblems] = useState<string[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (autoFocus) box.current?.focus(); }, [autoFocus]);

  const use = () => {
    const parsed = parsePaste(text, shifts);
    setProblems(parsed.problems);
    if (parsed.problems.length) return;
    setText('');
    onRows(parsed.rows, text);
  };

  return (
    <div className="controls">
      <label className="about" htmlFor="paste">
        Copy it from your spreadsheet and paste it here: names first, then Monday to Sunday. Use {listNames(shifts.map((s) => `${s.code} for ${s.name.toLowerCase()}`))}. Leave days off blank, and put "away" for leave or sickness so nobody asks them to cover.
      </label>
      <textarea id="paste" ref={box} rows={6} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Sam\tE\tE\tL\t\taway\tN\tN'} />
      <button type="button" className="main" disabled={!text.trim()} onClick={use}>{button}</button>
      {problems.length > 0 && (
        <div className="warn" role="alert">
          <p>Your rota hasn't changed. Fix {problems.length === 1 ? 'this' : 'these'} and try again:</p>
          <ul>{problems.slice(0, 6).map((p) => <li key={p}>{p}</li>)}{problems.length > 6 && <li>And {problems.length - 6} more.</li>}</ul>
        </div>
      )}
    </div>
  );
}

export const inWith = (rows: PastedRow[]) => `Your rota is in, with ${rows.length === 1 ? '1 person' : `${rows.length} people`}.`;
