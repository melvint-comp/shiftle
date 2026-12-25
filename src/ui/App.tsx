import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DAY_NAMES, slotName } from '../engine/rules';
import { SAMPLE_ABSENCE, sampleRota } from '../engine/sample';
import { applyPlan, existingShortfalls, gapsAfter, repair } from '../engine/solve';
import type { Ask, Rota } from '../engine/types';
import { scrolling } from '../look';
import { type Case, load, newCase, notesFor, offered, save, underWay } from '../store';
import { clock, listNames, nameOf, nowIn } from '../words';
import { Board } from './Board';
import { Closing } from './Closing';
import { Hours } from './Hours';
import { Panel } from './Panel';
import { Settings } from './Settings';
import { Setup } from './Setup';

export function App() {
  const [{ rota, open, closing }, setState] = useState(load);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(true);
  const [, tick] = useState(0);
  const side = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const [path, setPath] = useState(location.pathname);
  const inSettings = /^\/settings\/?$/.test(path);

  useEffect(() => setSaved(save({ rota, open, closing })), [rota, open, closing]);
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
    () => (open && result ? [...open.accepted, ...(offered(open, result)[open.choice]?.asks ?? [])] : []),
    [open, result],
  );
  const short = useMemo(() => existingShortfalls(rota), [rota]);
  const isSample = rota.sampleNow !== undefined;
  const canTry = isSample && rota.weeks.dana?.[5] && !editing && !open && !closing;
  const away = open ? nameOf(rota, open.absence.personId) : '';

  /** People may already have been messaged, so never drop that silently. */
  const mayLeave = () =>
    !open || !underWay(open) ||
    confirm(`You're part-way through covering for ${away}, and people may be waiting to hear from you. Leave it anyway?`);

  const setRota = (next: Rota) => setState({ rota: next, open: null, closing: null });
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
  /** `working` is whose changes go ahead. Null means the absence is called off. */
  const end = (working: Ask[] | null) => {
    if (!open) return;
    const notes = notesFor(rota, open, working ?? []);
    if (!working && !notes.length) return setState({ rota, open: null, closing: null });
    const left = working ? gapsAfter(rota, open.absence, working).map((g) => slotName(rota, g.slot)) : [];
    const text = !working ? `${away} is back on. The rota hasn't changed.`
      : left.length ? `${away} is marked away. ${listNames(left)} ${left.length === 1 ? 'is' : 'are'} short.`
      : "The rota's updated";
    setState({
      rota: working ? applyPlan(rota, open.absence, working) : rota,
      open: null, closing: { text, before: working ? rota : null, notes },
    });
  };
  const toggleEditing = () => {
    if (!editing && !mayLeave()) return;
    if (!editing) setState((s) => ({ ...s, open: null, closing: null }));
    setEditing(!editing);
  };
  const showExample = () => {
    if (confirm('This deletes your rota from this browser and shows the example. Carry on?')) setRota(sampleRota());
  };

  return (
    <>
      <header className="top">
        <a className="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28" />Smallest Ask</a>
        <nav aria-label="Rota">
          {inSettings ? (
            <button type="button" className="quiet" onClick={() => go('/')}>Back to the rota</button>
          ) : (
            <>
              <button type="button" className="quiet" onClick={toggleEditing}>
                {editing ? 'Done' : isSample ? 'Use your own rota' : 'Edit rota and rules'}
              </button>
              <button type="button" className="quiet gear" ref={gear} onClick={() => go('/settings')}>
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.500" /><circle cx="8" cy="17" r="2.500" />
                </svg>
                <span>Settings</span>
              </button>
            </>
          )}
          {isSample && !canTry && !open && !editing && !closing && !inSettings && <button type="button" className="quiet" onClick={() => setRota(sampleRota())}>Restart the example</button>}
        </nav>
      </header>
      {inSettings ? <main><Settings onDelete={isSample ? undefined : showExample} /></main> : <main>
        {editing ? (
          <div className="intro small"><h1>{isSample ? 'Use your own rota' : `Edit ${rota.place}`}</h1></div>
        ) : isSample ? (
          <div className="intro hero">
            <div>
              <h1>Someone can't make their shift. Ask the fewest people to fix it.</h1>
              <p>Tap the shift that needs covering. You'll see who to ask, what it would mean for them, and why the others don't fit.</p>
            </div>
            <Hours rota={rota} />
          </div>
        ) : (
          <div className="intro small">
            <h1>{rota.place}</h1>
            <p>{now >= 7 * 1440 ? 'This week is over. Paste or edit the new week to carry on.' : 'Tap the shift that needs covering.'}</p>
          </div>
        )}
        {!saved && <p className="warn" role="alert">This browser isn't saving your rota. You'll lose it when you close the page.</p>}

        <div className={open || canTry || closing ? 'desk with-panel' : 'desk'}>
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
            <p className="key"><span className="skill" aria-hidden="true" /> means {rota.skillName}</p>
            {short.length > 0 && (
              <p className="warn">
                Already short: {listNames([...short.slice(0, 4).map((g) => slotName(rota, g.slot)), ...(short.length > 4 ? [`${short.length - 4} more`] : [])])}.
              </p>
            )}
          </div>
          <div ref={side} className={canTry ? 'side first' : 'side'}>
            {canTry && (
              <section className="panel" aria-labelledby="try-title">
                <h2 id="try-title">It's Friday evening. Dana can't work tomorrow.</h2>
                <p className="lead">Dana was due on the early. Thirteen other people work here, and it's their Friday evening too. Who do you actually need to ask?</p>
                <button type="button" className="main" onClick={() => start(SAMPLE_ABSENCE.personId, SAMPLE_ABSENCE.days[0])}>Find out who to ask</button>
              </section>
            )}
            {open && result && (
              <Panel key={open.absence.personId} rota={rota} now={now} open={open} result={result} update={update} onEnd={end} />
            )}
            {closing && (
              <Closing
                closing={closing}
                onUndo={() => setState({ rota: closing.before!, open: null, closing: null })}
                onDone={() => setState({ rota, open: null, closing: null })}
              />
            )}
          </div>
        </div>
        {editing && <Setup rota={rota} change={setRota} onDelete={showExample} onDone={() => { setEditing(false); scrollTo(0, 0); }} />}
      </main>}
      <footer>
        <p>Your rota is kept in this browser, so anyone who uses it can see it. Smallest Ask never asks why someone is off, and its messages never say who it was.</p>
        <p>It follows the rules you give it. It doesn't know your contracts, your policies or the law, and it doesn't know what's going on in people's lives. You do.</p>
      </footer>
    </>
  );
}
