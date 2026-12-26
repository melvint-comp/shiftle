import { gains, gives, needOf, slotName, slotStart } from './engine/rules';
import { MAX_ASKS, applyPlan, existingShortfalls, gapsAfter } from './engine/solve';
import type { Absence, Ask, Gap, Plan, RepairResult, Rota } from './engine/types';
import { listNames, nameOf } from './words';

export const COUNT = ['nobody', 'one person', 'two people', 'three people', 'four people'];

/**
 * What's true about staffing once these changes are made, counted against the manager's own rules.
 * A plan only promises to leave no shift worse than before, so a shift that was already short may still be.
 * `full` means there is nothing left to warn about, and the text needs an opening such as "If they say yes,".
 */
export function coverSentence(rota: Rota, absence: Absence, asks: Ask[], now: number): { full: boolean; text: string } {
  const all = existingShortfalls(applyPlan(rota, absence, asks));
  const short = all.filter((g) => slotStart(rota, g.slot) > now);
  if (!short.length && asks.length) return { full: true, text: `${all.length ? 'every upcoming shift' : 'every shift'} is covered.` };

  const week = rota.weeks[absence.personId];
  const own = short.filter(({ slot }) => absence.days.includes(slot.day) && week[slot.day] === slot.shiftId);
  const others = short.length - own.length;
  const rest = others ? ` ${others} other upcoming ${others === 1 ? 'shift is' : 'shifts are'} still short.` : '';
  let text: string;
  if (own.length > 1) text = `${listNames(own.map((g) => slotName(rota, g.slot)))} would still be below your rules.`;
  else if (own.length) text = ownShift(rota, own[0]);
  else text = asks.length ? `This fills ${nameOf(rota, absence.personId)}'s gap.` : 'There are still enough people on without them.';
  return { full: false, text: text + rest };
}

function ownShift(rota: Rota, { slot, people, skilled }: Gap): string {
  const name = slotName(rota, slot);
  const need = needOf(rota, slot);
  if (!people) return `${name} would still be short of ${skilled} ${rota.skillName} ${skilled === 1 ? 'person' : 'people'}.`;
  const have = need.people - people;
  const skill = skilled ? `, including ${need.skilled} ${rota.skillName}` : '';
  return `This puts ${name} back to ${have} ${have === 1 ? 'person' : 'people'}. Your rules ask for ${need.people}${skill}.`;
}

/**
 * How few people it can be done with, claiming only what was checked. `count` is 0 when nothing was found. On a very hard
 * rota the search may only have finished for one change each, and then `proven` is false and this says so.
 */
export function minimumSentence(count: number, agreed: string[], proven: boolean): string {
  const keeping = agreed.length ? `Keeping the yes from ${listNames(agreed)}, ` : '';
  if (!count) {
    const limit = proven ? '' : ' changing one shift each';
    return keeping
      ? `${keeping}no plan works with up to ${COUNT[MAX_ASKS].replace(' ', ' more ')}${limit}.`
      : `No plan works with up to ${COUNT[MAX_ASKS]}${limit}.`;
  }
  if (keeping) return `${keeping}the fewest more to ask is ${COUNT[count]}${proven ? '' : ', if each changes one shift'}.`;
  return proven ? `The fewest it takes is ${COUNT[count]}.` : `If each person changes one shift, the fewest is ${COUNT[count]}.`;
}

/** When fewer people could do it by changing several shifts each, both plans are fair, so say what each one asks. */
export function tradeOff(rota: Rota, { plans, spread }: RepairResult, showing: Plan): { text: string; other: string } | null {
  if (!spread.length) return null;
  const names = (asks: Ask[]) => listNames(asks.map((a) => nameOf(rota, a.personId)));
  const [few, many] = [plans[0].asks, spread[0].asks];
  if (!spread.includes(showing)) {
    return {
      text: `This asks ${names(showing.asks.filter((a) => a.more))} to change more than one shift. You could spread it out instead.`,
      other: `Ask ${names(many)} for one shift each`,
    };
  }
  return {
    text: few.length === 1
      ? `This asks for one shift each. ${names(few)} could do it alone, by changing more than one shift.`
      : `This asks for one shift each. ${COUNT[few.length].replace(/^./, (c) => c.toUpperCase())} could do it, if somebody changes more than one shift.`,
    other: `Ask only ${names(few)}`,
  };
}

/**
 * The heading above everyone's reasons. It has to match the answer above it, and name the shift the reasons are about:
 * after a yes to a swap, that isn't the shift the absent person was on. `about` is for when several shifts need someone.
 */
export function whyHeading(rota: Rota, { gaps, plans, proven }: RepairResult, agreed: number): { title: string; about: string } {
  const [first, ...rest] = gaps.map((g) => slotName(rota, g.slot));
  const size = plans[0]?.asks.length ?? 0;
  const where = rest.length ? '' : ` for ${first}`;
  const one = `one ${agreed ? 'more ' : ''}person${proven ? '' : ' changing one shift'}`;
  return {
    title: !size ? `Why is there no plan${where}?` : size === 1 ? `Why not someone else${where}?` : `Why isn't ${one} enough${where}?`,
    about: rest.length ? `These reasons are about ${first}. ${listNames(rest)} ${rest.length === 1 ? 'needs' : 'need'} someone too.` : '',
  };
}

export const WEEK_LIMIT = 'Check rest against the week before or after. This rota covers one week.';
/** Whether a plan changes a shift close enough to another week for the rest rules to matter there. */
export const nearAnotherWeek = (asks: Ask[]) => asks.some((a) => [...gains(a), ...gives(a)].some(({ day }) => day === 0 || day >= 5));

export interface Ending {
  /** Whose changes go ahead. */
  working: Ask[];
  text: string;
}

/**
 * The two honest ways to stop at a dead end once somebody has said yes. Keeping a swap can move the gap to
 * another shift, perhaps tonight's, so then the ending that changes nobody's shift comes first.
 */
export function leavingShort(rota: Rota, absence: Absence, accepted: Ask[]): Ending[] {
  const without = gapsAfter(rota, absence, []).map((g) => slotName(rota, g.slot));
  const withThem = gapsAfter(rota, absence, accepted).map((g) => slotName(rota, g.slot));
  const [only] = accepted.length === 1 ? accepted : [];
  const name = only && nameOf(rota, only.personId);
  const given = only ? gives(only).map((s) => slotName(rota, s)) : [];

  const release: Ending = {
    working: [],
    text: `Leave ${listNames(without)} short, and ${given.length ? `keep ${name} on ${listNames(given)}` : "change nobody's shift"}`,
  };
  const moved = withThem.filter((s) => !without.includes(s));
  const how = moved.length === withThem.length ? 'will be short instead' : moved.length ? 'will be short' : 'will still be short';
  const kept = only ? `${name}'s ${only.more ? 'changes' : only.from ? 'swap' : 'extra shift'}` : `the changes for ${listNames(accepted.map((a) => nameOf(rota, a.personId)))}`;
  const keep: Ending = { working: accepted, text: `Keep ${kept}. ${listNames(withThem)} ${how}` };
  return moved.length ? [release, keep] : [keep, release];
}
