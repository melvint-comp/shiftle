import { describe, expect, it } from 'vitest';
import { coverSentence } from '../src/cover';
import { guessNeeds } from '../src/engine/guess';
import { existingShortfalls, repair, unplannedShifts } from '../src/engine/solve';
import { askMessage, listDays } from '../src/words';
import { FRIDAY_EVENING as now, SHORT_TEAM, asPasted, idOf } from './fixtures';

describe('a pasted rota', () => {
  const rota = asPasted(SHORT_TEAM);
  const alex = idOf(rota, 'Alex');

  it('needs the fewest people on any day the shift runs, and nobody on other days', () => {
    expect(rota.shifts.map(({ id, need, days }) => [id, need, days])).toEqual([
      ['E', 1, [0, 1, 2, 3, 4, 5, 6]], ['L', 1, [0, 1]], ['N', 1, [2, 4, 5]],
    ]);
    expect(rota.checkNeeds).toBe(true);
    expect(existingShortfalls(rota)).toEqual([]);
  });

  it('takes no workplace name, skill or clock from the example', () => {
    expect([rota.place, rota.skillName, rota.sampleNow, ...rota.shifts.map((s) => s.needSkilled)]).toEqual(['', '', undefined, 0, 0, 0]);
  });

  it('gives a true answer straight away: Chidi is enough on Saturday, and somebody has to replace Dee on Thursday', () => {
    const saturday = { personId: alex, days: [5] };
    expect(repair({ rota, absence: saturday, now }).plans).toEqual([{ asks: [], burden: 0 }]);
    expect(coverSentence(rota, saturday, [], now)).toEqual({ full: false, text: 'There are still enough people on without them.' });
    const thursday = repair({ rota, absence: { personId: idOf(rota, 'Dee'), days: [3] }, now: -1 });
    expect(thursday.gaps).toEqual([{ slot: { day: 3, shiftId: 'E' }, people: 1, skilled: 0 }]);
  });

  it('works it out again when the rota changes, and leaves a shift nobody works out of it', () => {
    const quiet = guessNeeds({ ...rota, weeks: { ...rota.weeks, [idOf(rota, 'Bea')]: Array(7).fill(null) } });
    expect(quiet.shifts.map(({ id, need, days }) => [id, need, days])).toEqual([['E', 1, [0, 1, 2, 3, 4, 5, 6]], ['L', 1, [1]], ['N', 1, [2]]]);
    const none = guessNeeds({ ...rota, people: [] });
    expect(none.shifts.every((s) => s.need === 1 && s.days!.length === 0)).toBe(true);
    expect(existingShortfalls(none)).toEqual([]);
  });

  it('points out somebody working on a day the rules say the shift does not run', () => {
    expect(unplannedShifts(rota)).toEqual([]);
    const moved = { ...rota, weeks: { ...rota.weeks, [alex]: [null, null, null, 'L', null, null, null] } };
    expect(unplannedShifts(moved)).toEqual([{ day: 3, shiftId: 'L' }]);
  });

  it('switches the skill rule off while the skill has no name', () => {
    const skilled = { ...rota, shifts: rota.shifts.map((s) => ({ ...s, needSkilled: 1 })) };
    expect(existingShortfalls(skilled)).toEqual([]);
    expect(existingShortfalls({ ...skilled, skillName: 'first-aid trained' })).toHaveLength(12);
  });

  it('never sends a message with a gap where the workplace name should be', () => {
    const ask = { personId: alex, to: { day: 3, shiftId: 'E' } };
    expect(askMessage(rota, ask, false)).toMatch(/^Hi Alex\. Could you work/);
    expect(askMessage({ ...rota, place: 'Fern Court' }, ask, false)).toMatch(/^Hi Alex, it's Fern Court\. Could you work/);
  });
});

it('describes the days a shift runs', () => {
  expect([[0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4], [5, 6], [2, 4, 5], [3]].map(listDays)).toEqual([
    'every day', 'Monday to Friday', 'Saturday and Sunday', 'Wednesday, Friday and Saturday', 'Thursday',
  ]);
});
