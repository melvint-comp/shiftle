import { describe, expect, it } from 'vitest';
import { applyAsk, brokenRules, burdenOf } from '../src/engine/rules';
import { applyPlan, askKey, existingShortfalls, repair, whyNotAlone } from '../src/engine/solve';
import { parsePaste } from '../src/engine/paste';
import { DEFAULT_SHIFTS, SAMPLE_ABSENCE, sampleRota } from '../src/engine/sample';
import type { Ask, Person, Rota, Week } from '../src/engine/types';
import { newCase, notesFor } from '../src/store';
import { askMessage, confirmMessage, notNeededMessage } from '../src/words';

const SHIFTS = [
  { id: 'E', name: 'Early', code: 'E', start: 420, end: 900, need: 1, needSkilled: 0 },
  { id: 'L', name: 'Late', code: 'L', start: 840, end: 1320, need: 1, needSkilled: 0 },
  { id: 'N', name: 'Night', code: 'N', start: 1305, end: 1875, need: 0, needSkilled: 0 },
];
const person = (id: string, over: Partial<Person> = {}): Person => ({
  id, name: id, skilled: false, maxHours: 40, noNights: false, off: [], noAsks: false, helped: [], ...over,
});
/** "E-L" means Early on Monday, nothing Tuesday, Late on Wednesday. */
const week = (text: string): Week => Array.from({ length: 7 }, (_, d) => (text[d] && text[d] !== '-' ? text[d] : null));
const rota = (rows: [Person, string][], over: Partial<Rota> = {}): Rota => ({
  place: 'Test', weekStart: '2026-12-21', skillName: 'medication-trained', minRestHours: 11, maxRunDays: 6,
  shifts: SHIFTS, people: rows.map(([p]) => p), weeks: Object.fromEntries(rows.map(([p, w]) => [p.id, week(w)])), away: {}, ...over,
});
const BEFORE = -1440;

describe('rules', () => {
  const r = rota([[person('a'), 'L']]);
  const ask = (to: string, day: number): Ask => ({ personId: 'a', to: { day, shiftId: to } });

  it('refuses a late followed by an early, and says how much rest there is', () => {
    expect(brokenRules(r, r.people[0], r.weeks.a, ask('E', 1), BEFORE)).toEqual(['only 9h rest after Monday late']);
  });
  it('allows exactly the minimum rest', () => {
    const exact = { ...r, minRestHours: 9 };
    expect(brokenRules(exact, r.people[0], r.weeks.a, ask('E', 1), BEFORE)).toEqual([]);
  });
  it('counts rest after a night that ends the next morning', () => {
    const n = rota([[person('a'), 'N']]);
    expect(brokenRules(n, n.people[0], n.weeks.a, ask('L', 1), BEFORE)[0]).toMatch(/6.8h rest after Monday night/);
  });
  it('respects hours, days off, nights, run length and shifts already under way', () => {
    const p = person('a', { maxHours: 40, off: [6], noNights: true });
    const full = rota([[p, 'EEEEE--']], { maxRunDays: 5 });
    expect(brokenRules(full, p, full.weeks.a, ask('E', 5), BEFORE)).toEqual([
      'would reach 48h, over their 40h limit', 'would be 6 days in a row',
    ]);
    expect(brokenRules(full, p, full.weeks.a, ask('N', 6), BEFORE)).toContain("doesn't work nights");
    expect(brokenRules(full, p, full.weeks.a, ask('E', 6), BEFORE)).toContain("can't work Sundays");
    expect(brokenRules(r, r.people[0], r.weeks.a, ask('E', 3), 3 * 1440 + 420)).toContain('the shift has already started');
  });
});

describe('repair', () => {
  it('asks nobody when the shift still has enough people', () => {
    const r = rota([[person('sick'), 'E'], [person('b'), 'E']]);
    expect(repair({ rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE }).plans).toEqual([{ asks: [], burden: 0 }]);
  });

  it('finds a two-person chain when nobody can cover alone', () => {
    // The early needs the skill. Only b has it, and b is on the late, which c can take over.
    const shifts = SHIFTS.map((s) => (s.id === 'E' ? { ...s, needSkilled: 1 } : s));
    const r = rota(
      [[person('sick', { skilled: true }), 'E'], [person('b', { skilled: true, maxHours: 8 }), 'L'], [person('c'), '']],
      { shifts },
    );
    const input = { rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE };
    const result = repair(input);
    expect(result.searchedTo).toBe(2);
    expect(result.plans.map((p) => p.asks)).toEqual([[
      { personId: 'b', to: { day: 0, shiftId: 'E' }, from: { day: 0, shiftId: 'L' } },
      { personId: 'c', to: { day: 0, shiftId: 'L' } },
    ]]);
    expect(whyNotAlone(input)).toEqual([
      { personId: 'b', reasons: ['could swap, but that leaves Monday late short'] },
      { personId: 'c', reasons: ['not medication-trained, which this shift needs'] },
    ]);
  });

  it('says so when no plan exists', () => {
    const r = rota([[person('sick'), 'E'], [person('b', { off: [0] }), '']]);
    const result = repair({ rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE });
    expect(result).toMatchObject({ plans: [], complete: true, searchedTo: 4 });
  });

  it('brings in someone with the key skill when the absent person had it', () => {
    const shifts = SHIFTS.map((s) => (s.id === 'E' ? { ...s, needSkilled: 1 } : s));
    const r = rota([[person('sick', { skilled: true }), 'E'], [person('b'), ''], [person('c', { skilled: true }), '']], { shifts });
    const input = { rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE };
    expect(repair(input).plans.map((p) => p.asks.map((a) => a.personId))).toEqual([['c']]);
    expect(whyNotAlone(input)).toEqual([{ personId: 'b', reasons: ['not medication-trained, which this shift needs'] }]);
  });

  it('keeps a yes and skips a no when it plans again', () => {
    const r = rota([[person('sick'), 'E'], [person('b'), ''], [person('c'), '']]);
    const absence = { personId: 'sick', days: [0] };
    const again = repair({ rota: r, absence, now: BEFORE, declined: ['b'] });
    expect(again.plans.map((p) => p.asks[0].personId)).toEqual(['c']);
    const agreed = again.plans[0].asks;
    expect(repair({ rota: r, absence, now: BEFORE, accepted: agreed }).plans[0].asks).toEqual([]);
  });

  it('prefers the person who has helped least in the last four weeks, and lets old favours fade', () => {
    const first = (helped: string[]) => {
      const r = rota([[person('sick'), 'E'], [person('b', { helped }), ''], [person('c'), '']]);
      return repair({ rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE }).plans[0].asks[0].personId;
    };
    expect(first(['2026-12-07'])).toBe('c');
    expect(first(['2026-10-05'])).toBe('b');
  });

  it('never asks someone who is away, or who would rather not be asked', () => {
    const r = rota(
      [[person('sick'), 'E'], [person('b'), ''], [person('c', { noAsks: true }), ''], [person('d'), '']],
      { away: { b: [0] } },
    );
    const input = { rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE };
    expect(repair(input).plans.map((p) => p.asks.map((a) => a.personId))).toEqual([['d']]);
    expect(whyNotAlone(input)).toEqual([
      { personId: 'b', reasons: ['away that day'] },
      { personId: 'c', reasons: ['would rather not be asked to cover'] },
    ]);
  });

  it('would sooner ask someone rested than someone just off a night', () => {
    // Both swap an equal later shift. b finished a night on Tuesday morning, and is listed first.
    const r = rota([[person('sick'), '--E'], [person('b'), 'N---E'], [person('c'), 'E---E']], { shifts: SHIFTS.map((s) => ({ ...s, need: 1 })) });
    const { plans } = repair({ rota: r, absence: { personId: 'sick', days: [2] }, now: BEFORE });
    expect(plans[0].asks[0].personId).toBe('c');
    expect(plans[0].burden).toBeLessThan(plans.find((p) => p.asks[0].personId === 'b')!.burden);
  });

  it('the example asks nobody to start an early straight after nights', () => {
    const r = sampleRota(new Date(2026, 11, 25));
    const names = (declined: string[], accepted: Ask[] = []) =>
      repair({ rota: r, absence: SAMPLE_ABSENCE, now: r.sampleNow!, declined, accepted }).plans[0].asks;
    const plan = names([]);
    expect(plan.map((a) => a.personId)).toEqual(['kofi', 'grace']);
    expect(names(['grace'], [plan[0]]).map((a) => a.personId)).toEqual(['owen']);
  });

  it('does not blame the absence for a shift that was already short', () => {
    const r = rota([[person('sick'), 'E'], [person('b'), '']]);
    expect(existingShortfalls(r).length).toBe(13);
    expect(repair({ rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE }).gaps).toHaveLength(1);
  });

  it('writes the agreed changes to the rota and remembers who helped', () => {
    const r = rota([[person('sick'), 'E'], [person('b'), '']]);
    const absence = { personId: 'sick', days: [0] };
    const after = applyPlan(r, absence, repair({ rota: r, absence, now: BEFORE }).plans[0].asks);
    expect([after.weeks.sick[0], after.weeks.b[0], after.people[1].helped]).toEqual([null, 'E', ['2026-12-21']]);
    expect(after.away.sick).toEqual([0]);
    expect(r.weeks.b[0]).toBeNull();
  });
});

describe('what people are sent', () => {
  const r = rota([[person('sick', { name: 'Dana Reed' }), 'E'], [person('b', { name: 'Patel, Sam' }), '-E'], [person('c', { name: 'Ana Lima' }), '']]);
  const swap: Ask = { personId: 'b', to: { day: 0, shiftId: 'E' }, from: { day: 1, shiftId: 'E' } };

  it('uses first names only, and never says who is off', () => {
    const texts = [askMessage(r, swap, false), confirmMessage(r, swap), notNeededMessage('Ana Lima')].join('\n');
    expect(texts).toMatch(/Hi Sam,/);
    expect(texts).not.toMatch(/Patel|Lima|Dana|Reed|sick/);
    expect(askMessage(r, swap, false)).toContain("It's fine to say no.");
  });

  it('closes the loop with everyone contacted, except those who already said no', () => {
    const extra: Ask = { personId: 'c', to: { day: 0, shiftId: 'E' } };
    const c = { ...newCase({ personId: 'sick', days: [0] }), accepted: [swap], contacted: { x: swap, y: extra } };
    expect(notesFor(r, c, [swap]).map((n) => n.text.slice(0, 14))).toEqual(['Thank you, Sam', "Hi Ana, you're"]);
    expect(notesFor(r, { ...c, out: { c: 'no' as const } }, [swap])).toHaveLength(1);
    expect(notesFor(r, c, []).every((n) => n.text.includes('keep to your usual shifts'))).toBe(true);
  });
});

describe('pasting a rota', () => {
  it('reads leave and sickness as away, never as free', () => {
    const { rows, problems } = parsePaste('Sam\tE\tAL\tsick\t\toff\tL\tN', SHIFTS);
    expect(problems).toEqual([]);
    expect(rows).toEqual([{ name: 'Sam', week: ['E', null, null, null, null, 'L', 'N'], away: [1, 2] }]);
  });
});

/** An independent, deliberately naive answer: try every set of single changes, then check the finished rota. */
function bruteForce(r: Rota, sick: string, day: number, max: number): { size: number; burden: number } | null {
  const cover = (weeks: Record<string, Week>) => {
    const m: Record<string, [number, number]> = {};
    for (const p of r.people) weeks[p.id].forEach((s, d) => {
      if (s) { const c = (m[`${d}${s}`] ??= [0, 0]); c[0]++; if (p.skilled) c[1]++; }
    });
    return m;
  };
  const before = cover(r.weeks);
  const start = { ...r.weeks, [sick]: r.weeks[sick].map((s, d) => (d === day ? null : s)) };
  const ok = (weeks: Record<string, Week>) => {
    const m = cover(weeks);
    return [0, 1, 2, 3, 4, 5, 6].every((d) => r.shifts.every((s) => {
      const had = before[`${d}${s.id}`] ?? [0, 0], has = m[`${d}${s.id}`] ?? [0, 0];
      return has[0] >= Math.min(s.need, had[0]) && has[1] >= Math.min(s.needSkilled, had[1]);
    }));
  };
  const others = r.people.filter((p) => p.id !== sick);
  const changes = others.map((p) => {
    const list: { week: Week; cost: number }[] = [];
    for (let d = 0; d < 7; d++) for (const s of r.shifts) {
      if (r.weeks[p.id][d] === s.id) continue;
      for (const from of [null, 0, 1, 2, 3, 4, 5, 6]) {
        if (from !== null && !r.weeks[p.id][from]) continue;
        const ask: Ask = { personId: p.id, to: { day: d, shiftId: s.id }, from: from === null ? undefined : { day: from, shiftId: r.weeks[p.id][from]! } };
        if (!brokenRules(r, p, r.weeks[p.id], ask, BEFORE).length) {
          list.push({ week: applyAsk(r.weeks[p.id], ask), cost: burdenOf(r, p, r.weeks[p.id], ask, BEFORE).reduce((n, i) => n + i.points, 0) });
        }
      }
    }
    return list;
  });
  const lightest = (i: number, left: number, weeks: Record<string, Week>): number => {
    if (left === 0) return ok(weeks) ? 0 : Infinity;
    let best = Infinity;
    for (let j = i; j < others.length; j++) for (const c of changes[j]) {
      best = Math.min(best, c.cost + lightest(j + 1, left - 1, { ...weeks, [others[j].id]: c.week }));
    }
    return best;
  };
  for (let size = 0; size <= max; size++) {
    const burden = lightest(0, size, start);
    if (burden < Infinity) return { size, burden };
  }
  return null;
}

describe('the answer really is the smallest, and the gentlest of that size', () => {
  it('agrees with brute force on 300 random rotas', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const sizes: Record<string, number> = {};
    for (let n = 0; n < 300; n++) {
      const people = Array.from({ length: 5 }, (_, i) => person(`p${i}`, {
        skilled: rand() < 0.45, noNights: rand() < 0.3, maxHours: rand() < 0.5 ? 16 : 24, off: rand() < 0.4 ? [Math.floor(rand() * 4)] : [],
      }));
      const shifts = SHIFTS.map((s) => ({ ...s, need: 1 + Math.floor(rand() * 2), needSkilled: rand() < 0.4 ? 1 : 0 }));
      const r = rota(people.map((p) => [p, Array.from({ length: 4 }, () => (rand() < 0.45 ? 'ELN'[Math.floor(rand() * 3)] : '-')).join('')]), { shifts });
      const day = r.weeks.p0.findIndex(Boolean);
      if (day < 0) continue;
      const result = repair({ rota: r, absence: { personId: 'p0', days: [day] }, now: BEFORE });
      const expected = bruteForce(r, 'p0', day, 2);
      const got = result.plans.length ? result.plans[0].asks.length : null;
      const best = got !== null && got <= 2 ? { size: got, burden: result.plans[0].burden } : null;
      expect(best, `rota ${n}`).toEqual(expected);
      for (const plan of result.plans) {
        const after = applyPlan(r, { personId: 'p0', days: [day] }, plan.asks);
        expect(new Set(plan.asks.map((a) => a.personId)).size).toBe(plan.asks.length);
        expect(after.weeks.p0[day]).toBeNull();
      }
      sizes[String(got)] = (sizes[String(got)] ?? 0) + 1;
    }
    console.log('plan sizes seen:', sizes);
    expect(sizes['1']).toBeGreaterThan(10);
    expect(sizes['2']).toBeGreaterThan(5);
  }, 60_000); // About 4 seconds on a laptop, and longer on a busy one.
});

/** A big team, each working four or five shifts of one kind. Staffing at 1 means every shift needs about everyone it has. */
function* bigRotas(size: number, staffing: number, seed = 11): Generator<Rota> {
  const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (;;) {
    const people = Array.from({ length: size }, (_, i) => person(`p${i}`, { skilled: rand() < 0.4, noNights: rand() < 0.3 }));
    const weeks = Object.fromEntries(people.map((p) => {
      const kind = p.noNights ? 'EL'[Math.floor(rand() * 2)] : 'ELN'[Math.floor(rand() * 3)];
      const days: Week = Array(7).fill(null);
      for (let left = kind === 'N' ? 4 : 4 + Math.floor(rand() * 2); left;) {
        const d = Math.floor(rand() * 7);
        if (!days[d]) { days[d] = kind; left--; }
      }
      return [p.id, days];
    }));
    const need = Math.round((size * 4.5 / 21) * staffing);
    yield { ...rota([]), people, weeks, shifts: DEFAULT_SHIFTS.map((s) => ({ ...s, need, needSkilled: Math.round(need * 0.35) })) };
  }
}

describe('someone off for most of the week, in a big team', () => {
  it.each([[30, 0.9], [60, 0.9], [60, 1.1]])('answers a team of %i at staffing %f without freezing the page', (size, staffing) => {
    const rotas = bigRotas(size, staffing);
    for (let n = 0; n < 12; n++) {
      const r = rotas.next().value as Rota;
      const days = r.weeks.p0.flatMap((s, d) => (s ? [d] : []));
      const started = performance.now();
      const result = repair({ rota: r, absence: { personId: 'p0', days }, now: BEFORE });
      expect(performance.now() - started, `rota ${n}`).toBeLessThan(1500);
      expect(result.complete, `rota ${n}`).toBe(true);
      expect(result.plans.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('planning again after people have been messaged', () => {
  it('keeps them in the plan when an equally small one allows it, even if it asks a little more', () => {
    // Eight people could take the early. h has helped lately, so is the last anyone would choose, but has already been asked.
    const r = rota([[person('sick'), 'E'], ...'abcdefg'.split('').map((id): [Person, string] => [person(id), '']), [person('h', { helped: ['2026-12-14'] }), '']]);
    const input = { rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE };
    const asked: Ask = { personId: 'h', to: { day: 0, shiftId: 'E' } };
    expect(repair(input).plans[0].asks[0].personId).toBe('a');
    expect(repair({ ...input, prefer: [askKey(asked)] }).plans[0].asks).toEqual([asked]);
  });

  it('never makes the plan bigger to keep someone', () => {
    const r = rota([[person('sick'), 'E'], [person('b'), ''], [person('c'), 'L'], [person('d'), '']]);
    const swap: Ask = { personId: 'c', to: { day: 0, shiftId: 'E' }, from: { day: 0, shiftId: 'L' } };
    const { plans } = repair({ rota: r, absence: { personId: 'sick', days: [0] }, now: BEFORE, prefer: [askKey(swap)] });
    expect(plans.map((p) => p.asks.map((a) => a.personId))).toEqual([['b'], ['d']]);
  });
});
