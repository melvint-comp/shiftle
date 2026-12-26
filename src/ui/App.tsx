import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HEADLINE, LIMITS, PRIVACY, SOURCE } from '../about';
import { DAY_NAMES, slotName } from '../engine/rules';
import { SAMPLE_ABSENCE, sampleRota } from '../engine/sample';
import { applyPlan, existingShortfalls, gapsAfter, repair, unplannedShifts } from '../engine/solve';
import { guessNeeds } from '../engine/guess';
import type { Ask, Rota } from '../engine/types';
import { scrolling } from '../look';
import { type Case, linksOf, load, newCase, notesFor, save, showing, underWay } from '../store';
import { clock, listNames, nameOf, nowIn } from '../words';
import { Board } from './Board';
import { Closing } from './Closing';
import { Hours } from './Hours';
import { Needs, type Notice, guessInWords } from './Needs';
import { type Draft, NewRota } from './NewRota';
import { useOldLinks } from './OldLinks';
import { Panel } from './Panel';
import { Settings } from './Settings';
import { Setup } from './Setup';

export function App() {
  const [state, setState] = useState(load);
  const { rota, open, closing, mine } = state;
  /** 'new' is choosing how to start a rota, 'edit' is changing one, 'shifts' is the same but opens at the shifts. */
  const [step, setStep] = useState<'new' | 'edit' | 'shifts' | null>(null);
  const editing = step === 'edit' || step === 'shifts';
  const [notice, setNotice] = useState<Notice | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [saved, setSaved] = useState(true);
  const oldLinks = useOldLinks();
  const [, tick] = useState(0);
  const side = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const [path, setPath] = useState(location.pathname);
  const inSettings = /^\/settings\/?$/.test(path);

  useEffect(() => setSaved(save(state)), [state]);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const moved = () => setPath(location.pathname);
    addEventListener('popstate', moved);
    return () => removeEventListener('popstate', moved);
  }, []);
  const go = (to: string) => {
    history.pushState(null, '', to);
    setPath(to);
    scrollTo(0, 0);
    if (to === '/') requestAnimationFrame(() => gear.current?.focus());
  };

  const now = nowIn(rota);
  const result = useMemo(() => {
    if (!open) return null;
    const { absence, accepted, out, prefer } = open;
    return repair({ rota, absence, now, accepted, declined: Object.keys(out), prefer });
  }, [rota, open, now]);
  const asks = useMemo(
    () => (open && result ? [...open.accepted, ...(showing(open, result)?.asks ?? [])] : []),
    [open, result],
  );
  const short = useMemo(() => existingShortfalls(rota), [rota]);
  const isSample = rota.sampleNow !== undefined;
  const unplanned = useMemo(() => unplannedShifts(rota), [rota]);
  const canTry = isSample && rota.weeks.dana?.[5] && !step && !open && !closing;
  const asking = Boolean(rota.checkNeeds) && !step && !open && !closing;
  const away = open ? nameOf(rota, open.absence.personId) : '';

  /** People may already have been messaged, so never drop that silently. Links can say it's off, but messages can't. */
  const mayLeave = () => {
    if (!open || !underWay(open)) return true;
    const links = linksOf(rota, open);
    const waiting = links ? "Their links will say they're not needed, but you'll have to tell anyone you've messaged." : 'People may be waiting to hear from you.';
    if (!confirm(`You're part-way through covering for ${away}. ${waiting} Leave it anyway?`)) return false;
    oldLinks.close(links && { manage: links.manage, names: links.names });
    return true;
  };

  // While the staffing is still a guess, it keeps up with the rota.
  const setRota = (next: Rota) => setState((s) => ({ ...s, rota: next.checkNeeds ? guessNeeds(next) : next, open: null, closing: null }));
  const show = (next: typeof step) => {
    setStep(next);
    if (next !== 'shifts') scrollTo(0, 0);
  };
  const start = (personId: string, day: number) => {
    if (!mayLeave()) return;
    setState((s) => ({ ...s, open: newCase({ personId, days: [day] }), closing: null }));
    if (matchMedia('(max-width: 1080px)').matches) {
      requestAnimationFrame(() => side.current?.scrollIntoView({ behavior: scrolling() }));
    }
  };
  const update = useCallback(
    (change: (c: Case) => Case) => setState((s) => (s.open ? { ...s, open: change(s.open) } : s)),
    [],
  );
  /** `working` is whose changes go ahead. Null means the absence is called off. `behind` is true if their links don't say so yet. */
  const end = (working: Ask[] | null, behind = false) => {
    if (!open) return;
    const links = linksOf(rota, open);
    if (links && !working?.length) oldLinks.close({ manage: links.manage, names: links.names });
    const notes = notesFor(rota, open, working ?? []);
    const close = (next: Rota, done: typeof closing) => setState((s) => ({ ...s, rota: next, open: null, closing: done }));
    if (!working && !notes.length) return close(rota, null);
    const left = working ? gapsAfter(rota, open.absence, working).map((g) => slotName(rota, g.slot)) : [];
    const text = !working ? `${away} is back on. The rota hasn't changed.`
      : left.length ? `${away} is marked away. ${listNames(left)} ${left.length === 1 ? 'is' : 'are'} short.`
      : "The rota's updated";
    close(working ? applyPlan(rota, open.absence, working) : rota, {
      text, before: working ? rota : null, notes, undoNotes: notesFor(rota, open, []), links: working?.length && links ? links : undefined, behind,
    });
  };
  const startEditing = (to: 'new' | 'edit') => {
    if (!mayLeave()) return;
    setState((s) => ({ ...s, open: null, closing: null }));
    setNotice(null);
    setDraft(null);
    show(to);
  };
  const agreeNeeds = () => {
    setState((s) => ({ ...s, rota: { ...s.rota, checkNeeds: undefined } }));
    setNotice(null);
    if (!open) title.current?.focus();
  };
  /** Puts back whatever was showing, and returns to the start of a new rota. */
  const undoNew = (back: Draft | null) => () => {
    setRota(rota);
    setNotice(null);
    setDraft(back);
    show('new');
  };
  const seeExample = () => {
    setState((s) => ({ rota: sampleRota(), open: null, closing: null, mine: { rota: s.rota, open: s.open, closing: s.closing } }));
    setNotice(null);
    show(null);
  };
  const seeMine = () => {
    if (!mayLeave()) return;
    setState((s) => (s.mine ? { ...s.mine } : s));
    show(null);
  };
  const deleteMine = () => {
    if (!confirm('This deletes your rota from this browser and shows the example. Carry on?')) return;
    for (const links of [linksOf(rota, open), mine && linksOf(mine.rota, mine.open)]) oldLinks.close(links && { manage: links.manage, names: links.names });
    setState({ rota: sampleRota(), open: null, closing: null });
    setNotice(null);
    show(null);
  };

  /** Everyone was told they're working, or was about to be. Now they need to hear that they aren't. */
  const undo = () => {
    if (!closing?.before) return;
    oldLinks.close(closing.links);
    const notes = closing.undoNotes ?? [];
    setState((s) => ({ ...s, rota: closing.before!, open: null, closing: notes.length ? { text: 'The rota is back as it was', before: null, notes } : null }));
  };

  return (
    <>
      <header className="top">
        <a className="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28" />Shiftle</a>
        <nav aria-label="Rota">
          {inSettings ? (
            <button type="button" className="quiet" onClick={() => go('/')}>Back to the rota</button>
          ) : (
            <>
              {step === 'new' ? <button type="button" className="quiet" onClick={() => show(null)}>Back to the example</button>
                : editing ? <button type="button" className="quiet" onClick={() => { setNotice(null); show(null); }}>Done</button>
                : isSample ? <button type="button" className="quiet" onClick={mine ? seeMine : () => startEditing('new')}>{mine ? 'Back to your rota' : 'Use your own rota'}</button>
                : <><button type="button" className="quiet" onClick={() => startEditing('edit')}>Edit your rota</button><button type="button" className="quiet" onClick={seeExample}>See the example</button></>}
              <button type="button" className="quiet gear" ref={gear} onClick={() => go('/settings')}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.500" /><circle cx="8" cy="17" r="2.500" />
                </svg>
                <span>Settings</span>
              </button>
            </>
          )}
          {isSample && !canTry && !open && !step && !closing && !inSettings && <button type="button" className="quiet" onClick={() => setRota(sampleRota())}>Restart the example</button>}
        </nav>
      </header>
      {inSettings ? <main><Settings onDelete={isSample && !mine ? undefined : deleteMine} /></main> : <main>
        {step ? (
          <div className="intro small"><h1>{step === 'new' ? 'Use your own rota' : isSample ? 'Edit the example' : 'Edit your rota'}</h1></div>
        ) : isSample ? (
          <div className="intro hero">
            <div>
              <h1>{HEADLINE}</h1>
              <p>Tap the shift that needs covering. You'll see who to ask, what it would mean for them, and why the others don't fit.</p>
            </div>
            <Hours rota={rota} />
          </div>
        ) : (
          <div className="intro small">
            <h1 ref={title} tabIndex={-1}>{rota.place.trim() || 'Your rota'}</h1>
            <p>{now >= 7 * 1440 ? 'This week is over. Paste or edit the new week to carry on.' : 'Tap the shift that needs covering.'}</p>
          </div>
        )}
        {!saved && <p className="warn" role="alert">This browser isn't saving your rota. You'll lose it when you close the page.</p>}
        {oldLinks.notice}

        {step === 'new' ? (
          <NewRota
            draft={draft}
            onUse={(next, text, from) => { setNotice({ text, undo: undoNew(from) }); setRota(next); show(null); }}
            onEmpty={(next) => { setNotice({ text: 'You have an empty rota. Add your team below, then choose their shifts above.', undo: undoNew(null) }); setRota(next); show('edit'); }}
            onExample={() => show('edit')}
          />
        ) : <>
        <div className={open || canTry || closing || asking ? 'desk with-panel' : 'desk'}>
          <div>
            {isSample && (
              <p className="caption">
                An example. Larkfield House and everyone in it are invented, and its clock is stopped at {DAY_NAMES[Math.floor(rota.sampleNow! / 1440)]} {clock(rota.sampleNow!)}.
              </p>
            )}
            <Board
              rota={rota} now={now} editing={editing} absence={open?.absence} asks={asks} agreed={open?.accepted.length ?? 0} onPick={start}
              onEdit={(id, day, value) => {
                const others = (rota.away[id] ?? []).filter((d) => d !== day);
                setRota({
                  ...rota,
                  weeks: { ...rota.weeks, [id]: rota.weeks[id].map((s, d) => (d === day ? (value === 'away' ? null : value) : s)) },
                  away: { ...rota.away, [id]: value === 'away' ? [...others, day].sort() : others },
                });
              }}
            />
            {rota.skillName.trim() && <p className="key"><span className="skill" aria-hidden="true" /> means {rota.skillName}</p>}
            {rota.checkNeeds && open && (
              <p className="key">Not checked yet: {guessInWords(rota)}, worked out from your rota. <button type="button" className="plain" onClick={agreeNeeds}>That's right</button></p>
            )}
            {short.length > 0 && (
              <p className="warn">
                Already short: {listNames([...short.slice(0, 4).map((g) => slotName(rota, g.slot)), ...(short.length > 4 ? [`${short.length - 4} more`] : [])])}.
              </p>
            )}
            {unplanned.length > 0 && (
              <p className="warn">
                Your rules say there's no {listNames(unplanned.slice(0, 4).map((s) => slotName(rota, s)))}, but someone is on it. If they can't work, nobody will be asked. You can change the days under Shifts, in <b>Edit your rota</b>.
              </p>
            )}
          </div>
          <div ref={side} className={canTry || asking ? 'side first' : 'side'}>
            {asking && <Needs rota={rota} notice={notice} onYes={agreeNeeds} onChange={() => { setNotice(null); show('shifts'); }} />}
            {canTry && (
              <section className="panel" aria-labelledby="try-title">
                <h2 id="try-title">It's Friday evening. Dana can't work tomorrow.</h2>
                <p className="lead">Dana was due on the early. Thirteen other people work here, and it's their Friday evening too. Who do you actually need to ask?</p>
                <button type="button" className="main" onClick={() => start(SAMPLE_ABSENCE.personId, SAMPLE_ABSENCE.days[0])}>Find out who to ask</button>
              </section>
            )}
            {open && result && (
              <Panel
                key={open.absence.personId} rota={rota} now={now} open={open} result={result} update={update} onEnd={end}
                onPlace={(place) => setState((s) => ({ ...s, rota: { ...s.rota, place } }))}
              />
            )}
            {closing && (
              <Closing
                closing={closing}
                onUndo={undo}
                onDone={() => setState((s) => ({ ...s, closing: null }))}
              />
            )}
          </div>
        </div>
        {editing && (
          <Setup
            rota={rota} atShifts={step === 'shifts'} notice={notice} change={setRota} onDelete={deleteMine}
            onNotice={(next) => setNotice({ ...next, undo: () => { next.undo(); setNotice(null); } })}
            onDone={() => { setNotice(null); show(null); }}
          />
        )}
        </>}
      </main>}
      <footer>
        <p>{PRIVACY}</p>
        <p>{LIMITS}</p>
        <p><a href={SOURCE.href}>{SOURCE.text}</a></p>
      </footer>
    </>
  );
}
