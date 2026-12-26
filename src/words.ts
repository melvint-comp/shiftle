import { DAY, DAY_NAMES, gains, gives, isNight, shiftOf, slotName } from './engine/rules';
import type { Ask, Rota, Slot } from './engine/types';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function dateOf(rota: Rota, day: number): Date {
  const [y, m, d] = rota.weekStart.split('-').map(Number);
  return new Date(y, m - 1, d + day);
}
export const shortDate = (rota: Rota, day: number) => {
  const d = dateOf(rota, day);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
};
export const clock = (minutes: number) => {
  const m = ((minutes % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/** "Friday 25 December, night (21:45 to 07:15 the next day)" */
export function longSlot(rota: Rota, slot: Slot): string {
  const s = shiftOf(rota, slot.shiftId);
  const d = dateOf(rota, slot.day);
  const end = `${clock(s.end)}${isNight(s) ? ' the next day' : ''}`;
  return `${DAY_NAMES[slot.day]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${s.name.toLowerCase()} (${clock(s.start)} to ${end})`;
}

export const nameOf = (rota: Rota, id: string) => rota.people.find((p) => p.id === id)?.name ?? 'Someone';

/** Only this much of a name ever leaves the browser. Copes with "Sam Patel" and "Patel, Sam". */
export function firstName(name: string): string {
  const [last, first] = name.split(',');
  return ((first?.trim() || last).trim().split(/\s+/)[0] || 'there').slice(0, 40);
}

export function listNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "every day", "Monday to Friday" or "Monday, Wednesday and Friday" */
export function listDays(days: number[]): string {
  if (days.length === 7) return 'every day';
  const [first, last] = [days[0], days[days.length - 1]];
  return days.length > 2 && last - first === days.length - 1 ? `${DAY_NAMES[first]} to ${DAY_NAMES[last]}` : listNames(days.map((d) => DAY_NAMES[d]));
}

const longSlots = (rota: Rota, slots: Slot[]) => listNames(slots.map((s) => longSlot(rota, s)));

/** The database keeps at most this much for each side of a request. */
const LABEL_LIMIT = 80;

/**
 * Those shifts in as much detail as a link can hold: "Saturday 26 December, early (07:00 to 15:00)" for one, and
 * shorter for several. Null if even the shortest doesn't fit, and then the message goes without a link.
 */
export function linkLabel(rota: Rota, slots: Slot[]): string | null {
  const brief = (slot: Slot, times: (start: string, end: string) => string) => {
    const s = shiftOf(rota, slot.shiftId);
    return `${DAY_NAMES[slot.day].slice(0, 3)} ${shortDate(rota, slot.day)} ${s.name.toLowerCase()}${times(clock(s.start), clock(s.end))}`;
  };
  return [
    longSlots(rota, slots),
    listNames(slots.map((s) => brief(s, (start, end) => ` ${start} to ${end}`))),
    listNames(slots.map((s) => brief(s, (start) => ` ${start}`))),
    listNames(slots.map((s) => brief(s, () => ''))),
  ].find((label) => label.length <= LABEL_LIMIT) ?? null;
}

/** The request. It never says who is off, and always says that no is fine. `again` is for someone already asked for something else. */
export function askMessage(rota: Rota, ask: Ask, others: boolean, link?: string, again = false): string {
  const swap = ask.from ? ` instead of ${longSlots(rota, gives(ask))}` : '';
  const wait = others || ask.from ? " Please keep to your usual shifts until I confirm." : '';
  const reply = link ? `Tap to say yes or no: ${link}` : 'Could you let me know either way?';
  return `Hi ${firstName(nameOf(rota, ask.personId))}${rota.place.trim() && `, it's ${rota.place.trim()}`}. ${again ? 'This replaces my last message. ' : ''}Could you work ${longSlots(rota, gains(ask))}${swap}? It's fine to say no.${wait}\n${reply}`;
}

export function confirmMessage(rota: Rota, ask: Ask): string {
  const off = ask.from ? ` You're no longer working ${longSlots(rota, gives(ask))}.` : '';
  return `Thank you, ${firstName(nameOf(rota, ask.personId))}. It's confirmed: you're working ${longSlots(rota, gains(ask))}.${off}`;
}

export const notNeededMessage = (name: string, several = false) =>
  `Hi ${firstName(name)}, you're not needed for the ${several ? 'shifts' : 'shift'} I messaged you about, so please keep to your usual shifts. Thanks for considering it.`;

/** Minutes from the rota's Monday 00:00. */
export function nowIn(rota: Rota, date = new Date()): number {
  if (rota.sampleNow !== undefined) return rota.sampleNow;
  const [y, m, d] = rota.weekStart.split('-').map(Number);
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return ((today - Date.UTC(y, m - 1, d)) / 86_400_000) * DAY + date.getHours() * 60 + date.getMinutes();
}

/** What somebody would be doing, in one line. */
export function describeAsk(rota: Rota, ask: Ask): string {
  if (ask.more) {
    const names = (slots: Slot[]) => listNames(slots.map((s) => slotName(rota, s)));
    return `Work ${names(gains(ask))}.${ask.from ? ` Give up ${names(gives(ask))}.` : ''}`;
  }
  if (!ask.from) return `Work ${slotName(rota, ask.to)}.`;
  if (ask.from.day === ask.to.day) return `Move from ${slotName(rota, ask.from)} to the ${slotName(rota, ask.to).slice(DAY_NAMES[ask.to.day].length + 1)}.`;
  return `Swap ${slotName(rota, ask.from)} for ${slotName(rota, ask.to)}.`;
}
