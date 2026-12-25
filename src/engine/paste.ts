import { newPerson } from './sample';
import type { Rota, Week } from './types';

export interface PastedRow {
  name: string;
  week: Week;
  away: number[];
}
export interface PasteResult {
  rows: PastedRow[];
  problems: string[];
}

const FREE = new Set(['', '-', '–', '—', 'off', 'o', 'x', 'do', 'rd', 'rest', 'free']);
/** Days that must never be treated as free. */
const AWAY = new Set(['a', 'al', 'a/l', 'away', 'leave', 'annual leave', 'hol', 'hols', 'holiday', 'pto', 'vac', 'vacation', 'sick', 's/l', 'sl', 'mat', 'pat', 'training', 'study', 'na', 'n/a']);
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MAX_PEOPLE = 60;

function cellsOf(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map((c) => c.trim());
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === ',' && !quoted) {
      cells.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  return [...cells, cell.trim()];
}

/** Reads rows copied from a spreadsheet: a name, then Monday to Sunday. A heading row is optional. */
export function parsePaste(text: string, shifts: Rota['shifts']): PasteResult {
  const problems: string[] = [];
  const rows: PastedRow[] = [];
  const codes = new Map(shifts.flatMap((s) => [[s.name.toLowerCase(), s.id], [s.code.toLowerCase(), s.id]]));
  let columns = [1, 2, 3, 4, 5, 6, 7];

  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  lines.forEach((line, index) => {
    const cells = cellsOf(line);
    const heading = DAYS.map((d) => cells.findIndex((c) => c.toLowerCase().startsWith(d.toLowerCase())));
    if (index === 0 && heading.filter((i) => i > 0).length >= 5) {
      if (heading.includes(-1)) problems.push('The heading row is missing a day. It needs Monday to Sunday.');
      else columns = heading;
      return;
    }
    const name = cells[0].slice(0, 40);
    if (!name) {
      problems.push(`Row ${index + 1} has no name.`);
      return;
    }
    if (rows.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
      problems.push(`${name} appears twice. If they're two people, give them different names.`);
      return;
    }
    const away: number[] = [];
    const week = columns.map((column, day) => {
      const cell = (cells[column] ?? '').toLowerCase();
      const id = codes.get(cell);
      if (id) return id;
      if (AWAY.has(cell)) away.push(day);
      else if (!FREE.has(cell)) problems.push(`${name}, ${DAYS[day]}: "${cells[column].slice(0, 20)}" isn't one of your shift codes.`);
      return null;
    });
    rows.push({ name, week, away });
  });

  if (!rows.length && !problems.length) problems.push('Paste at least one row: a name, then Monday to Sunday.');
  if (rows.length > MAX_PEOPLE) problems.push(`That's ${rows.length} people. The most it can hold is ${MAX_PEOPLE}.`);
  return { rows, problems };
}

/** Replaces the week. People already known by name keep their settings. */
export function applyPaste(rota: Rota, rows: PastedRow[]): Rota {
  const stamp = Date.now().toString(36);
  const people = rows.map(
    ({ name }, i) => rota.people.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? newPerson(`p${stamp}${i}`, name),
  );
  return {
    ...rota, people,
    weeks: Object.fromEntries(people.map((p, i) => [p.id, rows[i].week])),
    away: Object.fromEntries(people.map((p, i) => [p.id, rows[i].away])),
  };
}
