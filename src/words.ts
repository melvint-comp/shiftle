import { DAY, DAY_NAMES, isNight, shiftOf } from './engine/rules';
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

/** The request. It never says who is off, and always says that no is fine. */
export function askMessage(rota: Rota, ask: Ask, others: boolean, link?: string): string {
  const swap = ask.from ? ` instead of ${longSlot(rota, ask.from)}` : '';
  const wait = others || ask.from ? " Please keep to your usual shifts until I confirm." : '';
  const reply = link ? `Tap to say yes or no: ${link}` : 'Could you let me know either way?';
  return `Hi ${firstName(nameOf(rota, ask.personId))}, it's ${rota.place}. Could you work ${longSlot(rota, ask.to)}${swap}? It's fine to say no.${wait}\n${reply}`;
}

export function confirmMessage(rota: Rota, ask: Ask): string {
  const off = ask.from ? ` You're no longer working ${longSlot(rota, ask.from)}.` : '';
  return `Thank you, ${firstName(nameOf(rota, ask.personId))}. It's confirmed: you're working ${longSlot(rota, ask.to)}.${off}`;
}

export const notNeededMessage = (name: string) =>
  `Hi ${firstName(name)}, you're not needed for the shift I messaged you about, so please keep to your usual shifts. Thanks for considering it.`;

/** Minutes from the rota's Monday 00:00. */
export function nowIn(rota: Rota, date = new Date()): number {
  if (rota.sampleNow !== undefined) return rota.sampleNow;
  const [y, m, d] = rota.weekStart.split('-').map(Number);
  const today = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return ((today - Date.UTC(y, m - 1, d)) / 86_400_000) * DAY + date.getHours() * 60 + date.getMinutes();
}
