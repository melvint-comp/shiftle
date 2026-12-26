import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addAsks, answerAsk, confirmRequest, createRequest, linksAvailable, requestStatus, withdrawAsks } from '../backend/asks';
import { burdenOf, gains, gives, slotName, slotStart, weekAfter } from '../engine/rules';
import { askKey, whyNotAlone } from '../engine/solve';
import type { Ask, RepairResult, Rota } from '../engine/types';
import { COUNT, type Ending, WEEK_LIMIT, coverSentence, leavingShort, minimumSentence, nearAnotherWeek, tradeOff, whyHeading } from '../cover';
import { type Case, askedBefore, offered, retire, showing, strandedAsks, underWay } from '../store';
import { askMessage, describeAsk, firstName, linkLabel, listNames, nameOf } from '../words';
import { Message } from './Message';

interface Props {
  rota: Rota;
  now: number;
  open: Case;
  result: RepairResult;
  update: (change: (c: Case) => Case) => void;
  onPlace: (place: string) => void;
  /** Whose changes go ahead, or null if the absence is called off. `behind` means their links couldn't be updated. */
  onEnd: (working: Ask[] | null, behind?: boolean) => void;
}

const linkFor = (token: string) => `${location.origin}/reply#${token}`;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function Panel({ rota, now, open, result, update, onPlace, onEnd }: Props) {
  const { absence, accepted, out, contacted, links, manage, retired } = open;
  const plans = offered(open, result);
  const plan = showing(open, result);
  const pending = plan?.asks ?? [];
  const who = nameOf(rota, absence.personId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [linkState, setLinkState] = useState<'idle' | 'working' | 'failed'>('idle');
  const [offline, setOffline] = useState(false);
  const [behind, setBehind] = useState(false);
  const [resting, setResting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [news, setNews] = useState('');
  const declined = useMemo(() => Object.keys(out), [out]);
  const reasons = useMemo(
    () => whyNotAlone({ rota, absence, now, accepted, declined }).filter((r) => !out[r.personId]),
    [rota, absence, now, accepted, declined, out],
  );

  const toHeading = () => heading.current?.focus({ preventScroll: true });
  useEffect(toHeading, [absence.personId]);

  // Works out the plan again. Of the equally small ones, it keeps the one that lets down the fewest people already asked.
  const replan = useCallback((c: Case): Case => (
    { ...c, choice: 0, prefer: [...new Set([...Object.keys(c.contacted), ...Object.keys(c.links)])] }
  ), []);

  const sayYes = useCallback((ask: Ask) => {
    setNews(`${nameOf(rota, ask.personId)} said yes.`);
    update((c) => (c.accepted.some((a) => a.personId === ask.personId) || c.out[ask.personId]
      ? c
      : replan({ ...c, accepted: [...c.accepted, ask] })));
  }, [replan, rota, update]);

  const leaveOut = useCallback((ask: Ask, why: 'no' | 'skip') => {
    const name = nameOf(rota, ask.personId);
    setNews(why === 'no' ? `${name} said no, so the plan has changed.` : `The plan now leaves ${name} out.`);
    update((c) => replan({
      ...c, out: { ...c.out, [ask.personId]: why }, accepted: c.accepted.filter((a) => a.personId !== ask.personId),
    }));
  }, [replan, rota, update]);

  /** Puts someone back in the running, after a slip or a change of heart. Any old link stops counting. */
  const reopen = (personId: string) => {
    setNews(`${nameOf(rota, personId)} is back in the plan's options.`);
    update((c) => {
      const { [personId]: _was, ...rest } = c.out;
      const mine = Object.keys(c.links).filter((key) => key.startsWith(`${personId}>`));
      return replan(retire({ ...c, out: rest, accepted: c.accepted.filter((a) => a.personId !== personId) }, mine));
    });
    toHeading();
  };

  const live = [...pending, ...accepted];
  const stranded = strandedAsks(open, live);

  // Links for asks the plan has moved on from should say so, and keep saying so if the plan changes back.
  const liveKeys = new Set(live.map(askKey));
  const dropped = Object.keys(links).filter((key) => !liveKeys.has(key)).join('|');
  useEffect(() => {
    if (dropped) update((c) => retire(c, dropped.split('|')));
  }, [dropped, update]);

  const untold = (retired ?? []).filter((l) => !l.told);
  // A no given to the manager in person is recorded on the link as well, so the page can thank them for it.
  const saidNo = untold.filter((l) => out[l.personId] === 'no').map((l) => l.token).join();
  const old = untold.map((l) => l.ref).join();
  useEffect(() => {
    if (!manage || !old) return setBehind(false);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const refs = old.split(',');
    const tell = async () => {
      try {
        await Promise.all((saidNo ? saidNo.split(',') : []).map((token) => answerAsk(token, false)));
        await withdrawAsks(manage, refs);
        if (!stopped) update((c) => ({ ...c, retired: c.retired?.map((l) => (refs.includes(l.ref) ? { ...l, told: true } : l)) }));
      } catch {
        if (stopped) return;
        setBehind(true);
        timer = setTimeout(tell, 15_000);
      }
    };
    void tell();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [manage, old, saidNo, update]);

  // Collect replies while anyone with a link might still answer, or take back a yes.
  const watching = Boolean(manage && live.some((a) => links[askKey(a)]));
  const latest = useRef({ pending, accepted, links });
  latest.current = { pending, accepted, links };
  const collect = useCallback(async (): Promise<boolean> => {
    if (!manage) return false;
    const status = await requestStatus(manage);
    setOffline(!status || status.expired);
    if (!status) return false;
    const { pending: waiting, accepted: agreed, links: known } = latest.current;
    const answer = (a: Ask) => status.answers[known[askKey(a)]?.ref ?? ''];
    const no = [...agreed, ...waiting].find((a) => answer(a) === 'no');
    const yes = waiting.find((a) => answer(a) === 'yes');
    if (no) leaveOut(no, 'no');
    else if (yes) sayYes(yes);
    return Boolean(no || yes);
  }, [manage, leaveOut, sayYes]);

  useEffect(() => {
    if (!watching) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let resting = false;
    let busyAt = Date.now();
    // Slow down after a few minutes and stop after half an hour, so a page left open doesn't use up the
    // free backend allowance. It starts again as soon as somebody comes back to it.
    const check = async () => {
      const idle = Date.now() - busyAt;
      if (idle > 30 * 60_000) {
        resting = true;
        setResting(true);
        return;
      }
      if (!document.hidden) {
        try {
          if (await collect()) busyAt = Date.now();
        } catch {
          if (!stopped) setOffline(true);
        }
      }
      if (!stopped) timer = setTimeout(check, idle < 3 * 60_000 ? 4000 : 30_000);
    };
    const wake = () => {
      if (document.hidden) return;
      busyAt = Date.now();
      if (!resting) return;
      resting = false;
      setResting(false);
      check();
    };
    const signs = ['visibilitychange', 'pointerdown', 'keydown'];
    signs.forEach((name) => document.addEventListener(name, wake));
    window.addEventListener('focus', wake);
    timer = setTimeout(check, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
      setResting(false);
      signs.forEach((name) => document.removeEventListener(name, wake));
      window.removeEventListener('focus', wake);
    };
  }, [watching, collect]);

  const labels = (a: Ask) => ({ to: linkLabel(rota, gains(a)), from: a.from ? linkLabel(rota, gives(a)) : '' });
  // A very long list of shifts doesn't fit on a link, so that message goes without one.
  const fits = (a: Ask) => labels(a).to !== null && labels(a).from !== null;
  const unlinked = pending.filter((a) => !links[askKey(a)] && fits(a));
  const makeLinks = async () => {
    setLinkState('working');
    try {
      const refs = unlinked.map((a) => ({ key: askKey(a), ask: a, ref: crypto.randomUUID().slice(0, 13) }));
      const asks = refs.map(({ ask, ref }) => ({
        ref, first_name: firstName(nameOf(rota, ask.personId)), to_label: labels(ask).to!,
        ...(ask.from && { from_label: labels(ask).from! }),
      }));
      // Links last 3 days. If the earlier ones have run out, start afresh.
      const status = manage ? await requestStatus(manage) : null;
      const made = manage && status && !status.expired
        ? { manage_token: manage, links: await addAsks(manage, rota.place, asks) }
        : await createRequest(rota.place, asks);
      const tokens = new Map(made.links.map((l) => [l.ref, l.token]));
      update((c) => ({
        ...c, manage: made.manage_token,
        links: { ...c.links, ...Object.fromEntries(refs.map(({ key, ref }) => [key, { ref, token: tokens.get(ref)! }])) },
      }));
      setLinkState('idle');
      setOffline(false);
    } catch {
      setLinkState('failed');
    }
  };

  const finish = async () => {
    if (!manage || !accepted.length) return onEnd(accepted);
    setEnding(true);
    let late = false;
    try {
      const refs = accepted.flatMap((a) => links[askKey(a)]?.ref ?? []);
      if (!(await confirmRequest(manage, refs))) {
        await collect();
        setEnding(false);
        return;
      }
      // Confirming also succeeds when the links have run out, and then they can't say so.
      const status = await requestStatus(manage);
      late = !status || status.expired || status.outcome !== 'confirmed';
    } catch {
      // The reply service is down. The manager still has everyone's answer, and tells them next.
      late = true;
    }
    onEnd(accepted, late);
  };
  const leaveShort = ({ working }: Ending) => (working.length ? finish() : onEnd([]));

  const laterDays = rota.weeks[absence.personId]
    .map((shiftId, day) => (shiftId && slotStart(rota, { day, shiftId }) > now ? { day, shiftId } : null))
    .filter((s) => s !== null);
  const started = underWay(open) || declined.length > 0;
  const done = result.gaps.length === 0;
  const stuck = !done && result.plans.length === 0;
  const nameless = !rota.place.trim();
  const several = live.length > 1;

  let title: string;
  if (done) title = accepted.length ? 'Everyone said yes' : 'You don\'t need to ask anyone';
  else if (stuck) title = 'No plan found';
  else title = `Ask ${pending.length === 1 && accepted.length ? 'one more person' : COUNT[pending.length]}`;

  const agreed = accepted.map((a) => nameOf(rota, a.personId));
  const cover = stuck ? null : coverSentence(rota, absence, live, now);
  let lead: string;
  if (!result.complete) lead = 'This rota is too big to check completely, so there may be a plan it missed.';
  else if (stuck) lead = `${minimumSentence(0, agreed, result.proven)} You may need cover from outside the team.`;
  else if (done) lead = cover!.full ? `With ${listNames(agreed)} helping, ${cover!.text}` : cover!.text;
  else if (pending.length > 1 && plans === result.plans) lead = minimumSentence(pending.length, agreed, result.proven) + (cover!.full ? '' : ` ${cover!.text}`);
  else lead = cover!.full ? `If they say yes, ${cover!.text}` : cover!.text;
  const linked = pending.some((a) => links[askKey(a)]);
  const choice = plan && !done && !linked ? tradeOff(rota, result, plan) : null;
  const endings = stuck && accepted.length ? leavingShort(rota, absence, accepted) : [];
  const why = done ? null : whyHeading(rota, result, accepted.length);

  return (
    <section className="panel" aria-labelledby="plan-title">
      <p className="who">{who} can't work {listNames(absence.days.map((d) => slotName(rota, { day: d, shiftId: rota.weeks[absence.personId][d]! })))}.</p>
      <h2 id="plan-title" ref={heading} tabIndex={-1}>{title}</h2>
      <p className="lead">{lead}</p>
      <p className="sr" role="status">{news} {news && title}</p>

      {!started && laterDays.length > 1 && (
        <fieldset className="days">
          <legend>Is {who} off for more than one shift?</legend>
          {laterDays.map(({ day, shiftId }) => {
            const on = absence.days.includes(day);
            return (
              <label key={day}>
                <input
                  type="checkbox" checked={on} disabled={on && absence.days.length === 1}
                  onChange={() => update((c) => ({
                    ...c, choice: 0, prefer: undefined,
                    absence: { ...c.absence, days: on ? c.absence.days.filter((d) => d !== day) : [...c.absence.days, day].sort() },
                  }))}
                />
                {slotName(rota, { day, shiftId })}
              </label>
            );
          })}
        </fieldset>
      )}

      {choice && (
        <div className="trade">
          <p>{choice.text}</p>
          <button type="button" className="plain" onClick={() => { update((c) => ({ ...c, spread: !c.spread, choice: 0 })); toHeading(); }}>{choice.other}</button>
        </div>
      )}

      {nameless && pending.length > 0 && <PlaceForm onPlace={onPlace} />}

      {linksAvailable && !nameless && unlinked.length > 0 && (
        <div className="links">
          <button type="button" className="main" disabled={linkState === 'working'} onClick={makeLinks}>
            {linkState === 'working' ? 'Adding links' : unlinked.length === 1 ? 'Add a yes or no link' : 'Add yes or no links'}
          </button>
          <p className="note">
            Optional. People tap to answer and it shows up here. This sends a first name, "{rota.place}" and the shifts involved to our server, and nothing else. Links stop working after 3 days.
          </p>
          {linkState === 'failed' && <p className="warn" role="alert">Links aren't working right now. Send the messages as they are, and mark each answer here.</p>}
        </div>
      )}

      {live.length > 0 && (
        <ul className="asks">
          {accepted.map((a, i) => (
            <li key={askKey(a)} className="ask">
              <h3><span className="step agreed" aria-hidden="true">{i + 1}</span>{nameOf(rota, a.personId)} <span className="verdict">said yes</span></h3>
              <p>{describeAsk(rota, a)}</p>
              <button type="button" className="plain" onClick={() => reopen(a.personId)}>Undo {nameOf(rota, a.personId)}'s yes</button>
            </li>
          ))}
          {pending.map((a, i) => {
            const key = askKey(a);
            const person = rota.people.find((p) => p.id === a.personId)!;
            const week = rota.weeks[person.id];
            const link = links[key];
            const asked = Boolean(contacted[key] || link);
            return (
              <li key={key} className="ask">
                <h3><span className="step" aria-hidden="true">{accepted.length + i + 1}</span>{person.name}</h3>
                <p>{describeAsk(rota, a)}</p>
                <p className="cost">
                  {capital(listNames(burdenOf(rota, person, week, a, now).map((i) => i.why)))}. That makes {weekAfter(rota, person, week, a)}.
                </p>
                {!nameless && <Message
                  to={person.name} text={askMessage(rota, a, several, link && linkFor(link.token), askedBefore(open, a))}
                  onUsed={() => update((c) => ({ ...c, contacted: { ...c.contacted, [key]: a } }))}
                />}
                {link && (
                  <p className="note">
                    {offline ? "Can't check for replies right now, so mark the answer here." : resting ? 'Paused checking for replies. Tap anywhere to check again.' : `Waiting for ${person.name}. You can also mark the answer here.`}{' '}
                    <a href={linkFor(link.token)} target="_blank" rel="noreferrer">See what {person.name} sees</a>
                  </p>
                )}
                <div className="row answers">
                  <button type="button" className="good" onClick={() => { sayYes(a); toHeading(); }}>{person.name} said yes</button>
                  <button type="button" className="quiet" onClick={() => { leaveOut(a, 'no'); toHeading(); }}>{person.name} said no</button>
                </div>
                <button type="button" className="plain" onClick={() => { leaveOut(a, 'skip'); toHeading(); }}>
                  {asked ? `No answer from ${person.name}, try someone else` : `Don't ask ${person.name} this time`}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {live.length > 0 && nearAnotherWeek(live) && <p className="note">{WEEK_LIMIT}</p>}

      {behind && (
        <p className="warn" role="status">
          We can't update the links for {listNames([...new Set(untold.map((l) => nameOf(rota, l.personId)))])} right now, so they may still ask for an answer. We'll keep trying.
        </p>
      )}

      {stranded.length > 0 && !done && (
        <p className="warn">The plan has changed. You won't need {listNames([...new Set(stranded.map((a) => nameOf(rota, a.personId)))])} after all. There'll be a message to send them when this is settled.</p>
      )}

      {done && (
        <button type="button" className="main" disabled={ending} onClick={finish}>
          {ending ? 'Updating the rota' : 'Update the rota'}
        </button>
      )}
      {stuck && !endings.length && <button type="button" className="quiet" disabled={ending} onClick={finish}>Mark {who} away and leave the gap</button>}
      {endings.length > 0 && (
        <div className="endings" role="group" aria-labelledby="endings-title">
          <h3 id="endings-title">If you stop here</h3>
          <p>{who} will be marked away. Choose which shift is left short.</p>
          {endings.map((e, i) => (
            <button key={e.text} type="button" className={i ? 'quiet' : 'main'} disabled={ending} onClick={() => leaveShort(e)}>{e.text}</button>
          ))}
        </div>
      )}

      {declined.length > 0 && (
        <ul className="out">
          {declined.map((id) => (
            <li key={id}>
              {out[id] === 'no' ? `${nameOf(rota, id)} said no.` : `Not asking ${nameOf(rota, id)}.`}{' '}
              <button type="button" className="plain" onClick={() => reopen(id)}>Undo<span className="sr"> for {nameOf(rota, id)}</span></button>
            </li>
          ))}
        </ul>
      )}

      {plans.length > 1 && !done && !linked && (
        <div className="others">
          <h3>{plans === result.plans ? 'Or, just as few' : 'Or, for one shift each'}</h3>
          <ul>
            {plans.map((p, i) => p !== plan && (
              <li key={p.asks.map(askKey).join()}>
                <button type="button" className="plain" onClick={() => { update((c) => ({ ...c, choice: i })); toHeading(); }}>
                  Ask {listNames(p.asks.map((a) => nameOf(rota, a.personId)))}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {why && reasons.length > 0 && (
        <details className="why" open={stuck || undefined}>
          <summary>{why.title}</summary>
          {why.about && <p className="note">{why.about}</p>}
          <dl>
            {reasons.map((r) => (
              <div key={r.personId}>
                <dt>{nameOf(rota, r.personId)}</dt>
                <dd>{capital(r.reasons.join('; '))}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <button type="button" className="plain" onClick={() => onEnd(null)}>{who} can work after all</button>
    </section>
  );
}

/** Nobody should get a message from "Our team", so this comes before the first one. */
function PlaceForm({ onPlace }: { onPlace: (place: string) => void }) {
  const [text, setText] = useState('');
  return (
    <form className="naming" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onPlace(text.trim()); }}>
      <label htmlFor="place">What's your workplace called? Each message starts with it.</label>
      <div className="row">
        <input id="place" value={text} maxLength={60} autoComplete="organization" onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="main" disabled={!text.trim()}>Show the messages</button>
      </div>
    </form>
  );
}
