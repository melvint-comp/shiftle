import { DAY, burdenOf, hoursOf, isNight, shiftOf, slotStart, weekHours } from './rules';
import type { Ask, Person, Plan, Rota, Slot, Week } from './types';

/** The week as `repair` left it: who can be asked, and how far each shift is above or below what it must keep. */
export interface Position {
  rota: Rota;
  now: number;
  slots: Slot[];
  weeks: Record<string, Week>;
  askable: Person[];
  people: number[];
  skilled: number[];
  /** Asks already sent, by askKey. */
  prefer: Set<string>;
  keyOf: (ask: Ask) => string;
}

/** Keeps the page responsive on a very hard rota. If it runs out, the app claims only what it checked. */
const MAX_STEPS = 30_000;
const NONE: number[][] = [];

/** Someone in the plan so far: the shifts they'd take on, and the ones they'd give up, as positions in `slots`. */
interface Helper {
  person: Person;
  gains: number[];
  gives: number[];
  /** The least this could end up asking of them, however the plan is finished. */
  floor: number;
}

/**
 * Looks for a plan with at most `most` people, where anyone may change as many of their shifts as it takes.
 *
 * Like the search in `repair`, it always works on one empty place, because somebody has to fill it. The difference is
 * that the person can be someone already in the plan. People only give up a shift when a rule requires it, which loses
 * nothing: giving up fewer shifts never leaves the rota shorter.
 */
export function widerPlans(at: Position, most: number, limit: number): { plans: Plan[]; complete: boolean } {
  if (most < 1) return { plans: [], complete: true };
  const { rota, now, slots, weeks, askable, prefer, keyOf } = at;
  const people = [...at.people];
  const skilled = [...at.skilled];
  const shifts = slots.map((s) => shiftOf(rota, s.shiftId));
  const starts = slots.map((s) => slotStart(rota, s));
  const ends = slots.map((s, i) => s.day * DAY + shifts[i].end);
  const where = new Map(slots.map((s, i) => [`${s.day}:${s.shiftId}`, i]));
  const own = new Map(askable.map((p) => [p, weeks[p.id].flatMap((id, day) => (id ? [where.get(`${day}:${id}`)!] : []))]));
  const missing = (i: number) => Math.max(0, -people[i], -skilled[i]);

  /** Whether one person could work both: different days, with enough rest between. */
  const apart = (a: number, b: number) =>
    slots[a].day !== slots[b].day && (starts[a] < starts[b] ? starts[b] - ends[a] : starts[a] - ends[b]) >= rota.minRestHours * 60;
  /** The shifts each person could be asked to work at all. */
  const open = new Map(askable.map((p) => [p, slots.map(({ day }, i) =>
    starts[i] > now && !p.off.includes(day) && !rota.away[p.id]?.includes(day) && !(p.noNights && isNight(shifts[i])))]));

  /** Whether they could work all of `held`, going by hours and days in a row. `added` is the part that's new to them. */
  const bearable = (person: Person, held: number[], added: number[]) => {
    const hours = held.reduce((n, s) => n + hoursOf(shifts[s]), 0);
    if (hours > person.maxHours && hours > weekHours(rota, weeks[person.id])) return false;
    const worked = Array(7).fill(false);
    for (const s of held) worked[slots[s].day] = true;
    return added.every((s) => {
      let run = 1;
      for (let d = slots[s].day - 1; d >= 0 && worked[d]; d--) run++;
      for (let d = slots[s].day + 1; d < 7 && worked[d]; d++) run++;
      return run <= rota.maxRunDays;
    });
  };

  /** Every smallest set of shifts this person would have to give up so that they could also work `slot`. */
  const known = new Map<string, number[][]>();
  const waysToAdd = (person: Person, gains: number[], gives: number[], slot: number): number[][] => {
    if (!open.get(person)![slot] || gives.includes(slot) || gains.some((g) => !apart(g, slot))) return NONE;
    const key = `${person.id}|${gains.join()}|${gives.join()}|${slot}`;
    const before = known.get(key);
    if (before) return before;
    const ways = work();
    known.set(key, ways);
    return ways;

    function work(): number[][] {
      // Anything too close to the new shift has to go, and can't if it has already started.
      const mine = own.get(person)!.filter((s) => !gives.includes(s));
      const clash = mine.filter((s) => !apart(s, slot));
      if (clash.some((s) => starts[s] <= now)) return [];
      const kept = mine.filter((s) => !clash.includes(s));
      const added = [...gains, slot];
      const fits = (drop: number[]) => bearable(person, [...kept.filter((s) => !drop.includes(s)), ...added], added);
      if (fits([])) return [clash];
      const loose = kept.filter((s) => starts[s] > now);
      const found: number[][] = [];
      for (let size = 1; size <= loose.length; size++) {
        for (const drop of choose(loose, size)) {
          if (!found.some((f) => f.every((s) => drop.includes(s))) && fits(drop)) found.push(drop);
        }
      }
      return found.map((drop) => [...clash, ...drop]);
    }
  };

  const askOf = ({ person, gains, gives }: Helper): Ask => {
    const sorted = (list: number[]) => [...list].sort((a, b) => a - b).map((i) => slots[i]);
    const [to, ...moreTo] = sorted(gains);
    const [from, ...moreFrom] = sorted(gives);
    return {
      personId: person.id, to, ...(from && { from }),
      ...((moreTo.length > 0 || moreFrom.length > 0) && { more: { to: moreTo, from: moreFrom } }),
    };
  };
  const costs = new Map<string, number>();
  const costOf = (ask: Ask): number => {
    const key = keyOf(ask);
    const cost = costs.get(key) ?? burdenOf(rota, rota.people.find((p) => p.id === ask.personId)!, weeks[ask.personId], ask, now).reduce((n, i) => n + i.points, 0);
    costs.set(key, cost);
    return cost;
  };

  const shift = (person: Person, slot: number, by: 1 | -1) => {
    people[slot] += by;
    if (person.skilled) skilled[slot] += by;
  };
  // Every way for someone new to the plan to fill each place, lightest first.
  const first = slots.map((_, slot) => askable.flatMap((person) => waysToAdd(person, [], [], slot).map((gives) => {
    const helper: Helper = { person, gains: [slot], gives, floor: 2 };
    return { ...helper, cost: costOf(askOf(helper)) };
  })).sort((a, b) => a.cost - b.cost));

  const skilledFirst = first.map((list) => list.filter((h) => h.person.skilled));

  // How many more shifts than now each person could end up with, going by hours alone. Swaps don't fill a rota that's short overall.
  const shortest = Math.min(...rota.shifts.map(hoursOf));
  const spareShifts = new Map(askable.map((p) => {
    const held = own.get(p)!.length;
    const most = Math.floor(Math.max(p.maxHours, weekHours(rota, weeks[p.id])) / shortest + 1e-9);
    return [p, Math.max(0, Math.min(7, most) - held)];
  }));
  const byRoom = [...askable].sort((a, b) => spareShifts.get(b)! - spareShifts.get(a)!);
  const skilledByRoom = byRoom.filter((p) => p.skilled);
  /** The most shifts the plan could still add to the week as a whole, from the people in it and `left` more. */
  const roomLeft = (left: number, from: Person[], skilledOnly: boolean) => {
    let room = 0;
    for (const h of team) if (!skilledOnly || h.person.skilled) room += spareShifts.get(h.person)! - h.gains.length + h.gives.length;
    let more = left;
    for (const p of from) {
      if (!more || !spareShifts.get(p)) break;
      if (joined.has(p)) continue;
      room += spareShifts.get(p)!;
      more--;
    }
    return room;
  };

  // An ask that has already been sent is worth more than any difference in how much is asked.
  const KEEP = 1000;
  const reach = new Set([...prefer].map((k) => k.slice(0, k.indexOf('>')))).size;
  let steps = 0;
  let best: (Plan & { group: string; score: number })[] = [];
  let seen = new Set<string>();
  const team: Helper[] = [];
  const joined = new Set<Person>();
  const perDay = [0, 0, 0, 0, 0, 0, 0];

  /**
   * A shift given up early on can turn out not to matter, once the same person has given up another. Hand back anything
   * no rule takes from them, and then drop any shift somebody took on only to fill in for that.
   */
  const tidied = (): Helper[] => {
    const plan = team.map((h) => ({ ...h }));
    const over = [people.slice(), skilled.slice()];
    const change = ({ person }: Helper, slot: number, by: 1 | -1) => {
      over[0][slot] += by;
      if (person.skilled) over[1][slot] += by;
    };
    for (let again = true; again;) {
      again = false;
      for (const h of plan) {
        const back = h.gives.find((g) => {
          const held = [...own.get(h.person)!.filter((s) => s === g || !h.gives.includes(s)), ...h.gains];
          return h.gains.every((s) => apart(s, g)) && bearable(h.person, held, h.gains);
        });
        if (back !== undefined) {
          h.gives = h.gives.filter((s) => s !== back);
          change(h, back, 1);
          again = true;
        }
        const spare = h.gains.length > 1 ? h.gains.find((s) => over[0][s] > 0 && (!h.person.skilled || over[1][s] > 0)) : undefined;
        if (spare !== undefined) {
          h.gains = h.gains.filter((s) => s !== spare);
          change(h, spare, -1);
          again = true;
        }
      }
    }
    return plan;
  };

  const record = () => {
    const asks = tidied().map(askOf);
    const burden = asks.reduce((n, a) => n + costOf(a), 0);
    const score = burden - KEEP * asks.filter((a) => prefer.has(keyOf(a))).length;
    const group = asks.map((a) => a.personId).sort().join();
    const same = best.find((p) => p.group === group);
    if (same && same.score <= score) return;
    best = [...best.filter((p) => p !== same), { asks, burden, group, score }]
      .sort((a, b) => a.score - b.score || a.group.localeCompare(b.group)).slice(0, limit);
  };

  /** `left` is how many more people may join. */
  const search = (left: number) => {
    if (steps++ >= MAX_STEPS) return;
    let gap = -1;
    let places = 0;
    let total = 0;
    let totalSkilled = 0;
    let fewest = Infinity;
    perDay.fill(0);
    for (let i = 0; i < slots.length; i++) {
      total += people[i];
      totalSkilled += skilled[i];
      const n = missing(i);
      if (!n) continue;
      places += n;
      perDay[slots[i].day] += n;
      const choices = (people[i] >= 0 ? skilledFirst : first)[i].length;
      if (choices < fewest) {
        gap = i;
        fewest = choices;
      }
    }
    if (gap < 0) return record();
    // Nobody works two shifts in a day, so each day needs a different person for each empty place.
    for (let d = 0; d < 7; d++) {
      if (perDay[d] > left && perDay[d] > left + team.filter((h) => h.gains.every((g) => slots[g].day !== d)).length) return;
    }
    if (-total > roomLeft(left, byRoom, false) || -totalSkilled > roomLeft(left, skilledByRoom, true)) return;
    const least = team.reduce((n, h) => n + h.floor, 0) + 2 * places - KEEP * Math.min(reach, team.length + left);
    if (best.length === limit && least >= best[limit - 1].score) return;
    const state = `${left}|${team.map((h) => `${h.person.id}+${[...h.gains].sort()}-${[...h.gives].sort()}`).sort().join('|')}`;
    if (seen.has(state)) return;
    seen.add(state);

    const needsSkill = people[gap] >= 0;
    for (const h of [...team]) {
      if (needsSkill && !h.person.skilled) continue;
      for (const gives of waysToAdd(h.person, h.gains, h.gives, gap)) {
        const i = team.indexOf(h);
        team[i] = { ...h, gains: [...h.gains, gap], gives: [...h.gives, ...gives], floor: h.floor + 2 };
        shift(h.person, gap, 1);
        gives.forEach((s) => shift(h.person, s, -1));
        search(left);
        gives.forEach((s) => shift(h.person, s, 1));
        shift(h.person, gap, -1);
        team[i] = h;
      }
    }
    if (!left) return;
    for (const h of needsSkill ? skilledFirst[gap] : first[gap]) {
      if (joined.has(h.person)) continue;
      team.push(h);
      joined.add(h.person);
      shift(h.person, gap, 1);
      h.gives.forEach((s) => shift(h.person, s, -1));
      search(left - 1);
      h.gives.forEach((s) => shift(h.person, s, 1));
      shift(h.person, gap, -1);
      team.pop();
      joined.delete(h.person);
    }
  };

  for (let size = 1; size <= most && !best.length && steps < MAX_STEPS; size++) {
    seen = new Set();
    search(size);
  }
  return { plans: best.map(({ asks, burden }) => ({ asks, burden })), complete: best.length > 0 || steps < MAX_STEPS };
}

function choose(list: number[], size: number): number[][] {
  if (!size) return [[]];
  return list.flatMap((item, i) => choose(list.slice(i + 1), size - 1).map((rest) => [item, ...rest]));
}
