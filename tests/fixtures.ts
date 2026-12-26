import { applyPaste, parsePaste } from '../src/engine/paste';
import { guessNeeds } from '../src/engine/guess';
import { blankRota, sampleRota } from '../src/engine/sample';
import type { Rota } from '../src/engine/types';

/** Friday 18:40, the moment every fixture is checked at. */
export const FRIDAY_EVENING = 4 * 1440 + 18 * 60 + 40;

/** Invented people. With the example's staffing rules (`pasted`), most of their shifts are short. */
export const SHORT_TEAM = `Staff	Mon	Tue	Wed	Thu	Fri	Sat	Sun
Alex	E	E	E	Off	Off	Early	E
Bea	L	l	Sick	A/L	N	N	
Chidi	E	L	N	X	Holiday	E	E
Dee		E	E	E	E		`;

/** Bea or Chidi could take both of Alex's shifts, or each could take one. */
export const TWO_SHIFTS = `Alex						E	E
Bea							
Chidi							`;

/** A pasted team, held to the example's staffing rules. */
export function pasted(text: string): Rota {
  const { shifts, skillName } = sampleRota();
  return { ...asPasted(text), shifts, skillName, checkNeeds: undefined, place: 'Test' };
}
/** The same rota as the app makes it, with the staffing worked out from the paste. */
export function asPasted(text: string): Rota {
  const blank = blankRota();
  const { rows, problems } = parsePaste(text, blank.shifts);
  if (problems.length) throw new Error(problems.join(' '));
  return guessNeeds(applyPaste(blank, rows));
}
export const idOf = (rota: Rota, name: string) => rota.people.find((p) => p.name === name)!.id;
