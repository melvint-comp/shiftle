import type { Person, Rota, ShiftType, Week } from './types';

export const DEFAULT_SHIFTS: ShiftType[] = [
  { id: 'E', name: 'Early', code: 'E', start: 420, end: 900, need: 3, needSkilled: 1 },
  { id: 'L', name: 'Late', code: 'L', start: 840, end: 1320, need: 3, needSkilled: 1 },
  { id: 'N', name: 'Night', code: 'N', start: 1305, end: 1875, need: 2, needSkilled: 1 },
];

export const newPerson = (id: string, name: string, over: Partial<Person> = {}): Person => ({
  id, name, skilled: false, maxHours: 40, noNights: false, off: [], noAsks: false, helped: [], ...over,
});

// Name, week, then anything that isn't the default. "a" is a day away.
const TEAM: [string, string, Partial<Person>?][] = [
  ['Dana', '--EEEEE', { skilled: true, noNights: true }],
  ['Priya', 'LLLLL--', { skilled: true }],
  ['Tom', '--EEEEE'],
  ['Marisol', '---EEaE', { maxHours: 32, noNights: true }],
  ['Kofi', 'LNN-N--', { skilled: true }],
  ['Ellen', 'EEE--LL', { skilled: true, noNights: true }],
  ['Yusuf', 'EELL-E-', { off: [4] }],
  ['Grace', 'N----NN', { skilled: true }],
  ['Owen', 'N----NN'],
  ['Ines', '-NNN---', { maxHours: 30, off: [0] }],
  ['Hana', 'LL-NN--', { skilled: true }],
  ['Femi', '-LLLL-L'],
  ['Ruth', 'E---LL-', { maxHours: 24, noNights: true, off: [6] }],
  ['Callum', '-E---LL', { maxHours: 24 }],
];

/** Monday of the week containing `date`, as a local ISO date. */
export function mondayOf(date: Date): string {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** An invented care home. Its clock is fixed at Friday 18:40, so the example always plays out the same way. */
export function sampleRota(today = new Date()): Rota {
  const weeks: Record<string, Week> = {};
  const away: Rota['away'] = {};
  const people = TEAM.map(([name, week, over]) => {
    const id = name.toLowerCase();
    weeks[id] = [...week].map((c) => (c === '-' || c === 'a' ? null : c));
    away[id] = [...week].flatMap((c, day) => (c === 'a' ? [day] : []));
    return newPerson(id, name, over);
  });
  return {
    place: 'Larkfield House', weekStart: mondayOf(today), skillName: 'medication-trained',
    minRestHours: 11, maxRunDays: 5, shifts: DEFAULT_SHIFTS, people, weeks, away, sampleNow: 4 * 1440 + 18 * 60 + 40,
  };
}

/** Where a manager's own rota starts: usual shift times and rest rules, and nothing about the example's staffing or skill. */
export const blankRota = (today = new Date()): Rota => ({
  place: '', weekStart: mondayOf(today), skillName: '', minRestHours: 11, maxRunDays: 5,
  shifts: DEFAULT_SHIFTS.map((s) => ({ ...s, need: 1, needSkilled: 0, days: [] })),
  people: [], weeks: {}, away: {}, checkNeeds: true,
});

export const SAMPLE_ABSENCE = { personId: 'dana', days: [5] };
