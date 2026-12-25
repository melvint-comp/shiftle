import { sampleRota } from './engine/sample';
import { askKey } from './engine/solve';
import type { Absence, Ask, Rota } from './engine/types';
import { confirmMessage, nameOf, notNeededMessage } from './words';

/** One absence being sorted out. The plan itself is always recalculated, never stored. */
export interface Case {
  absence: Absence;
  choice: number;
  accepted: Ask[];
  /** People out of the running, and whether they said no or the manager chose not to ask. */
  out: Record<string, 'no' | 'skip'>;
  /** Asks whose message has been copied or shared, by askKey. */
  contacted: Record<string, Ask>;
  /** The asks already sent when the plan was last worked out, so that sending another doesn't reorder it. */
  prefer?: string[];
  manage?: string;
  links: Record<string, { ref: string; token: string }>;
}

/** What's left to do once an absence is settled: tell people. */
export interface Closing {
  text: string;
  /** The rota as it was, for undo. Null when nothing changed. */
  before: Rota | null;
  notes: { name: string; text: string }[];
}

export interface Saved {
  rota: Rota;
  open: Case | null;
  closing: Closing | null;
}

const KEY = 'smallest-ask:v2';

export const newCase = (absence: Absence): Case => ({
  absence, choice: 0, accepted: [], out: {}, contacted: {}, links: {},
});

/** True once somebody may have heard about it, so it shouldn't be dropped without a word. */
export const underWay = (c: Case) =>
  c.accepted.length + Object.keys(c.contacted).length + Object.keys(c.links).length > 0;

/** Messages owed to people when a case ends: thanks to those working, a stand-down for anyone else contacted. */
export function notesFor(rota: Rota, c: Case, confirmed: boolean): Closing['notes'] {
  const working = confirmed ? c.accepted : [];
  const helping = new Set(working.map((a) => a.personId));
  const told = new Map([...Object.values(c.contacted), ...c.accepted].map((a) => [a.personId, a]));
  return [
    ...working.map((a) => ({ name: nameOf(rota, a.personId), text: confirmMessage(rota, a) })),
    ...[...told.keys()]
      .filter((id) => !helping.has(id) && c.out[id] !== 'no')
      .map((id) => ({ name: nameOf(rota, id), text: notNeededMessage(nameOf(rota, id)) })),
  ];
}

/** Asks someone may have seen that the current plan no longer includes. */
export function strandedAsks(c: Case, live: Ask[]): Ask[] {
  const keys = new Set(live.map(askKey));
  return Object.values(c.contacted).filter((a) => !keys.has(askKey(a)) && c.out[a.personId] !== 'no');
}

function looksRight(value: unknown): value is Saved {
  const rota = (value as Saved | null)?.rota;
  if (!rota || !Array.isArray(rota.people) || !Array.isArray(rota.shifts) || !rota.away) return false;
  if (!/^\d{4}-\d\d-\d\d$/.test(rota.weekStart)) return false;
  const ids = new Set(rota.shifts.map((s) => s.id));
  return rota.people.every((p) => {
    const week = rota.weeks?.[p.id];
    return Array.isArray(p.off) && Array.isArray(p.helped) && Array.isArray(week) && week.length === 7 && week.every((s) => s === null || ids.has(s));
  });
}

export function load(): Saved {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (looksRight(value)) return value;
  } catch {
    // Unreadable or blocked storage: start from the example.
  }
  return { rota: sampleRota(), open: null, closing: null };
}

/** False when the browser won't store it, so the page can say so. */
export function save(state: Saved): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
