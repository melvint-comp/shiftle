import { sampleRota } from './engine/sample';
import { askKey } from './engine/solve';
import type { Absence, Ask, Plan, RepairResult, Rota } from './engine/types';
import { confirmMessage, nameOf, notNeededMessage } from './words';

/** One absence being sorted out. The plan itself is always recalculated, never stored. */
export interface Case {
  absence: Absence;
  /** Which of `offered` is showing. */
  choice: number;
  /** The manager would rather ask more people for one shift each than fewer people for several. */
  spread?: boolean;
  accepted: Ask[];
  /** People out of the running, and whether they said no or the manager chose not to ask. */
  out: Record<string, 'no' | 'skip'>;
  /** Asks whose message has been copied or shared, by askKey. */
  contacted: Record<string, Ask>;
  /** The asks already sent when the plan was last worked out, so that sending another doesn't reorder it. */
  prefer?: string[];
  manage?: string;
  /** Links for asks in the plan now, by askKey. */
  links: Record<string, { ref: string; token: string }>;
  /** Links for asks the plan has moved on from. A closed link can't be opened again, so these never count as `links`. */
  retired?: OldLink[];
}

export interface OldLink {
  ref: string;
  token: string;
  personId: string;
  /** True once the link itself says so. */
  told?: boolean;
}

/** What's left to do once an absence is settled: tell people. */
export interface Closing {
  text: string;
  /** The rota as it was, for undo. Null when nothing changed. */
  before: Rota | null;
  notes: { name: string; text: string }[];
  /** What to tell the same people if the change is undone. */
  undoNotes?: { name: string; text: string }[];
  /** Every link in this case, so that undoing the change can close them. */
  links?: ClosedLinks;
  /** The links couldn't be updated, so they may not say it's confirmed. */
  behind?: boolean;
}

/** Links to close, and whose they are in case it doesn't work. Without `refs`, the whole request is closed. */
export interface ClosedLinks {
  manage: string;
  refs?: string[];
  names: string[];
}

export interface Screen {
  rota: Rota;
  open: Case | null;
  closing: Closing | null;
}

export interface Saved extends Screen {
  /** The manager's own rota, exactly as they left it, while they look at the example. */
  mine?: Screen;
}

const KEY = 'shiftle:v2';

export const newCase = (absence: Absence): Case => ({
  absence, choice: 0, accepted: [], out: {}, contacted: {}, links: {},
});

/** The plan on screen. The list can get shorter while a rota is saved, so fall back to the first. */
export const showing = (c: Case, result: RepairResult): Plan | undefined => {
  const plans = offered(c, result);
  return plans[c.choice] ?? plans[0];
};

/** The plans to choose between: as few people as possible, or more people with one change each if the manager prefers that. */
export const offered = (c: Case, result: RepairResult): Plan[] =>
  (c.spread && result.spread.length ? result.spread : result.plans);

/** True once somebody may have heard about it, so it shouldn't be dropped without a word. */
export const underWay = (c: Case) =>
  c.accepted.length + Object.keys(c.contacted).length + Object.keys(c.links).length + (c.retired?.length ?? 0) > 0;

const ownerOf = (key: string) => key.slice(0, key.indexOf('>'));

/** Takes these links, by askKey, out of the plan for good. */
export function retire(c: Case, keys: string[]): Case {
  const gone = keys.filter((key) => c.links[key]);
  if (!gone.length) return c;
  return {
    ...c,
    links: Object.fromEntries(Object.entries(c.links).filter(([key]) => !gone.includes(key))),
    retired: [...(c.retired ?? []), ...gone.map((key) => ({ ...c.links[key], personId: ownerOf(key) }))],
  };
}

/** Every link in a case that is being left, or null if there are none. */
export function linksOf(rota: Rota, c: Case | null | undefined): ClosedLinks | null {
  const links = c ? [...Object.entries(c.links).map(([key, l]) => ({ ref: l.ref, personId: ownerOf(key) })), ...(c.retired ?? [])] : [];
  if (!c?.manage || !links.length) return null;
  return { manage: c.manage, refs: links.map((l) => l.ref), names: [...new Set(links.map((l) => nameOf(rota, l.personId)))] };
}

/** Messages owed to people when a case ends: thanks to those working, a stand-down for anyone else contacted. */
export function notesFor(rota: Rota, c: Case, working: Ask[]): Closing['notes'] {
  const helping = new Set(working.map((a) => a.personId));
  const told = new Map([...Object.values(c.contacted), ...c.accepted].map((a) => [a.personId, a]));
  return [
    ...working.map((a) => ({ name: nameOf(rota, a.personId), text: confirmMessage(rota, a) })),
    ...[...told.keys()]
      .filter((id) => !helping.has(id) && c.out[id] !== 'no')
      .map((id) => ({ name: nameOf(rota, id), text: notNeededMessage(nameOf(rota, id), Boolean(told.get(id)!.more)) })),
  ];
}

/** People who were messaged but aren't in the plan any more. */
export function strandedAsks(c: Case, live: Ask[]): Ask[] {
  const ids = new Set(live.map((a) => a.personId));
  return Object.values(c.contacted).filter((a) => !ids.has(a.personId) && c.out[a.personId] !== 'no');
}

/** Whether this person already has a message that no longer counts: about something different, or with a link that's closed. */
export const askedBefore = (c: Case, ask: Ask) =>
  Object.values(c.contacted).some((a) => a.personId === ask.personId
    && (askKey(a) !== askKey(ask) || Boolean(c.retired?.some((l) => l.personId === a.personId))));

function looksRight(value: unknown): value is Screen {
  const rota = (value as Screen | null)?.rota;
  if (!rota || !Array.isArray(rota.people) || !Array.isArray(rota.shifts) || !rota.away) return false;
  if (!/^\d{4}-\d\d-\d\d$/.test(rota.weekStart)) return false;
  if (!rota.shifts.every((s) => s.days === undefined || Array.isArray(s.days))) return false;
  const ids = new Set(rota.shifts.map((s) => s.id));
  return rota.people.every((p) => {
    const week = rota.weeks?.[p.id];
    return Array.isArray(p.off) && Array.isArray(p.helped) && Array.isArray(week) && week.length === 7 && week.every((s) => s === null || ids.has(s));
  });
}

export function load(): Saved {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (looksRight(value)) {
      const { mine } = value as Saved;
      return { ...value, mine: looksRight(mine) ? mine : undefined };
    }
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
