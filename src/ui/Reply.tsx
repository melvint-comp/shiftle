import { useCallback, useEffect, useRef, useState } from 'react';
import { type AskView, answerAsk, viewAsk } from '../backend/asks';

/** Shows whichever request is in the address, and starts again when another link is opened in the same tab. */
export function Reply() {
  const [token, setToken] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const changed = () => setToken(location.hash.slice(1));
    addEventListener('hashchange', changed);
    return () => removeEventListener('hashchange', changed);
  }, []);
  return <Request key={token} token={token} />;
}

/** What the person being asked sees: one request, and an easy no. */
function Request({ token }: { token: string }) {
  const [ask, setAsk] = useState<AskView | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'sending' | 'missing'>('loading');
  const [problem, setProblem] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  const read = useCallback(async () => {
    if (!/^[0-9a-f]{64}$/.test(token)) return setState('missing');
    try {
      const found = await viewAsk(token);
      setProblem('');
      setAsk(found);
      setState(found ? 'ready' : 'missing');
    } catch {
      setProblem("This page can't connect right now. Check your signal and try again, or reply to the message you were sent.");
      setState('ready');
    }
  }, [token]);

  useEffect(() => {
    void read();
    // People come back to this tab to see if it's confirmed.
    const back = () => document.hidden || void read();
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [read]);

  const send = async (yes: boolean) => {
    setState('sending');
    setProblem('');
    try {
      const found = await answerAsk(token, yes);
      setAsk(found);
      setState(found ? 'ready' : 'missing');
      heading.current?.focus();
    } catch {
      setProblem("Your answer didn't send. Try again, or reply to the message you were sent.");
      setState('ready');
    }
  };

  if (state === 'loading') return <main className="reply" aria-busy="true"><p role="status">Opening your message</p></main>;
  if (state === 'missing') {
    return (
      <main className="reply">
        <h1>This link doesn't work any more</h1>
        <p>It may have expired, or part of it may be missing. You can just reply to the message you were sent.</p>
      </main>
    );
  }
  if (!ask) {
    return (
      <main className="reply">
        <h1>Can't open this yet</h1>
        <p role="alert">{problem}</p>
        <button type="button" className="main" onClick={() => { setState('loading'); void read(); }}>Try again</button>
      </main>
    );
  }

  const { state: stage, answer, place } = ask;
  const open = stage === 'open';
  const busy = state === 'sending';
  let title = `${ask.first_name}, could you help?`;
  let next = '';
  if (answer === 'no') {
    title = 'Thanks for letting us know';
    next = `That's completely fine. Please keep to your usual shifts. If that's wrong, or you change your mind, tell ${place} directly.`;
  } else if (stage === 'stood_down') {
    title = "You're not needed for this any more";
    next = `Please keep to your usual shifts, unless ${place} has sent you a newer message. ${answer ? 'Thank you for saying yes.' : 'Thanks for considering it.'}`;
  } else if (stage === 'expired') {
    title = 'This message has expired';
    next = answer
      ? `You said yes. If ${place} hasn't told you that it's confirmed, check with them.`
      : `You don't need to do anything here. If you're not sure what's happening, check with ${place}.`;
  } else if (stage === 'confirmed') {
    title = "It's confirmed. Thank you.";
  } else if (answer === 'yes') {
    title = `Thank you, ${ask.first_name}`;
    next = `Please keep to your usual shifts until ${place} confirms. This page will say so too.`;
  }

  return (
    <main className="reply">
      {/* Only once it is settled: a tick after a yes could look as if the swap were already final. */}
      {stage === 'confirmed' && answer !== 'no' && (
        <svg className="tick" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
          <circle cx="24" cy="24" r="24" /><path d="M14 25l7 7 13-15" pathLength={1} />
        </svg>
      )}
      <p className="who">{place}</p>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {next && <p>{next}</p>}
      {(open || stage === 'confirmed') && answer !== 'no' && (
        <dl className="change">
          <div><dt>{stage === 'confirmed' ? "You're working" : "You'd work"}</dt><dd>{ask.to_label}</dd></div>
          {ask.from_label && <div><dt>Instead of</dt><dd>{ask.from_label}</dd></div>}
        </dl>
      )}
      {problem && <p className="warn" role="alert">{problem}</p>}
      {open && !answer && (
        <>
          <div className="row">
            <button type="button" className="good" disabled={busy} onClick={() => send(true)}>Yes, I can</button>
            <button type="button" className="quiet" disabled={busy} onClick={() => send(false)}>No, I can't</button>
          </div>
          <p className="note">It's fine to say no, and you won't be asked why. Only {place} gets your answer.</p>
        </>
      )}
      {open && answer === 'yes' && (
        <button type="button" className="plain" disabled={busy} onClick={() => send(false)}>Sorry, I can't after all</button>
      )}
    </main>
  );
}
