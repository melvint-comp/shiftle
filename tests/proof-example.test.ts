import { describe, expect, it } from 'vitest';
import { sampleRota } from '../src/engine/sample';
import { repair } from '../src/engine/solve';
import { FRIDAY_EVENING, TWO_SHIFTS, idOf, pasted } from './fixtures';
import { slowSolve } from './slow-solver';

describe('the example rota, on Friday at 18:40', () => {
  const rota = sampleRota();
  const now = FRIDAY_EVENING;
  const pairs = ['grace+hana', 'grace+kofi', 'hana+owen', 'kofi+owen'];
  const names = (groups: string[][]) => groups.map((g) => [...g].sort().join('+')).sort();

  /** The answers a separate search gave before this file was written. */
  const expected = (id: string, day: number): string[] => {
    if ((id === 'kofi' || id === 'hana') && day === 4) return ['grace', 'owen'];
    if (id === 'grace') return ['hana+owen', 'kofi+owen'];
    if (id === 'owen') return ['grace+hana', 'grace+kofi'];
    return pairs;
  };
  const upcoming = rota.people.flatMap((p) => rota.weeks[p.id].flatMap((s, day) =>
    (s && day * 1440 + rota.shifts.find((x) => x.id === s)!.start > now ? [[p.id, day] as const] : [])));

  const check = (personId: string, days: number[], want: string[], declined: string[] = []) => {
    const input = { rota, absence: { personId, days }, now, declined };
    for (const freedom of ['one', 'any'] as const) {
      expect(names(slowSolve(input, freedom, 4)?.groups ?? []), `${freedom} change`).toEqual(want);
    }
    const { plans, proven } = repair(input);
    expect(proven).toBe(true);
    const app = new Set(names(plans.map((p) => p.asks.map((a) => a.personId))));
    expect(app.size > 0).toBe(want.length > 0);
    for (const group of app) expect(want).toContain(group);
  };

  it.each(upcoming)('%s off on day %i', (id, day) => check(id, [day], expected(id, day)));
  it('Dana off on Saturday and Sunday', () => check('dana', [5, 6], ['grace+hana+kofi+owen']));
  it('Dana off on Saturday, after Grace and Owen say no', () => check('dana', [5], [], ['grace', 'owen']));
});

describe('where one person could take both shifts', () => {
  const people = (text: string) => {
    const rota = pasted(text);
    const input = { rota, absence: { personId: idOf(rota, 'Alex'), days: [5, 6] }, now: FRIDAY_EVENING };
    return {
      app: repair(input).plans[0]?.asks.length ?? null,
      one: slowSolve(input, 'one', 4)?.size ?? null,
      any: slowSolve(input, 'any', 4)?.size ?? null,
    };
  };
  it('the app finds that person', () => {
    expect(people(TWO_SHIFTS)).toEqual({ app: 1, one: 2, any: 1 });
  });
  it('even when they are the only one left', () => {
    expect(people(TWO_SHIFTS.split('\n').slice(0, 2).join('\n'))).toEqual({ app: 1, one: null, any: 1 });
  });
});
