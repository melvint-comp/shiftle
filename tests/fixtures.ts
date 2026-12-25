import { applyPaste, parsePaste } from '../src/engine/paste';
import { emptyRota, sampleRota } from '../src/engine/sample';
import type { Rota } from '../src/engine/types';

/** Friday 18:40, the moment every fixture is checked at. */
export const FRIDAY_EVENING = 4 * 1440 + 18 * 60 + 40;

/** Invented people. Pasted over the example, so the example's staffing rules still apply and most shifts are short. */
export const SHORT_TEAM = `Staff	Mon	Tue	Wed	Thu	Fri	Sat	Sun
Alex	E	E	E	Off	Off	Early	E
Bea	L	l	Sick	A/L	N	N	
Chidi	E	L	N	X	Holiday	E	E
Dee		E	E	E	E		`;

/** Bea or Chidi could take both of Alex's shifts, but the app only looks at one change each. */
export const TWO_SHIFTS = `Alex						E	E
Bea							
Chidi							`;

export function pasted(text: string): Rota {
  const base = sampleRota();
  const { rows, problems } = parsePaste(text, base.shifts);
  if (problems.length) throw new Error(problems.join(' '));
  return applyPaste({ ...emptyRota(base), people: [] }, rows);
}
export const idOf = (rota: Rota, name: string) => rota.people.find((p) => p.name === name)!.id;
