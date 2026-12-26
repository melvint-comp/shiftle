/** A shift pattern such as "Early". Times are minutes from midnight; `end` passes 1440 when it finishes the next day. */
export interface ShiftType {
  id: string;
  name: string;
  code: string;
  start: number;
  end: number;
  need: number;
  /** How many of the people on shift must hold the key skill. */
  needSkilled: number;
  /** The days (0 = Monday) it runs. Left out when it runs every day. */
  days?: number[];
}

export interface Person {
  id: string;
  name: string;
  skilled: boolean;
  maxHours: number;
  noNights: boolean;
  /** Days (0 = Monday) this person can never work. */
  off: number[];
  /** They would rather not be asked to cover. They never are. */
  noAsks: boolean;
  /** The Monday of each week they covered for someone. Raises the cost of asking again soon. */
  helped: string[];
}

/** One shift id, or null, for each day Monday to Sunday. */
export type Week = (string | null)[];

export interface Rota {
  place: string;
  /** ISO date of the Monday. */
  weekStart: string;
  /** Reads as "Ana is ...", for example "medication-trained". Empty means there's no skill rule. */
  skillName: string;
  minRestHours: number;
  maxRunDays: number;
  shifts: ShiftType[];
  people: Person[];
  weeks: Record<string, Week>;
  /** Days this week each person is away: leave, sickness, anything. The reason is never recorded. */
  away: Record<string, number[]>;
  /** True while the number of people each shift needs is a guess the manager hasn't agreed with yet. */
  checkNeeds?: boolean;
  /** A fixed clock for the sample rota, in minutes from Monday 00:00. */
  sampleNow?: number;
}

export interface Slot {
  day: number;
  shiftId: string;
}

export interface Absence {
  personId: string;
  days: number[];
}

/**
 * What one person is asked: work `to`, and stop working `from` if it is set. Usually that's all.
 * `more` holds the rest when they'd change several shifts, so read them all with `gains` and `gives`.
 */
export interface Ask {
  personId: string;
  to: Slot;
  from?: Slot;
  more?: { to: Slot[]; from: Slot[] };
}

export interface Plan {
  asks: Ask[];
  burden: number;
}

export interface Gap {
  slot: Slot;
  people: number;
  skilled: number;
}

export interface RepairInput {
  rota: Rota;
  absence: Absence;
  /** Minutes from Monday 00:00. */
  now: number;
  /** Changes already agreed. They stay put when the plan is worked out again. */
  accepted?: Ask[];
  /** People who said no, or whom the manager chose not to ask. */
  declined?: string[];
  /** Asks already sent, by askKey. Among equally small plans, those that keep the most of them come first. */
  prefer?: string[];
}

export interface RepairResult {
  gaps: Gap[];
  /** The best few of the smallest size, best first. No two ask the same group of people. */
  plans: Plan[];
  /** When `plans` need somebody to change several shifts: the best few that ask more people for one change each. */
  spread: Plan[];
  /** True if every smaller group was ruled out, however many shifts each person changed. */
  proven: boolean;
  /** False only if the search hit its safety limit, so a plan may have been missed. */
  complete: boolean;
  /** The number of asks in `plans`, or the largest size ruled out when there are none. */
  searchedTo: number;
}

export interface WhyNot {
  personId: string;
  reasons: string[];
}
