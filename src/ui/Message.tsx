import { useState } from 'react';

const canShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

/** A message ready to send: the phone's own share sheet where there is one, and copying everywhere. */
export function Message({ to, text, onUsed }: { to: string; text: string; onUsed?: () => void }) {
  const [state, setState] = useState<'idle' | 'copied' | 'blocked'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('blocked');
    }
    onUsed?.();
  };
  const share = async () => {
    try {
      await navigator.share({ text });
      onUsed?.();
    } catch (error) {
      // Closing the share sheet is a choice, not a fault.
      if ((error as Error).name !== 'AbortError') await copy();
    }
  };

  return (
    <div className="message">
      <blockquote aria-label={`Message to ${to}`}>{text}</blockquote>
      <div className="row">
        {canShare && <button type="button" className="quiet" onClick={share}>Send to {to}</button>}
        <button type="button" className="quiet" onClick={copy} aria-label={`Copy message to ${to}`}>Copy message</button>
        <span className="note" role="status">{state === 'copied' && 'Copied. Paste it into a text or chat.'}</span>
      </div>
      {state === 'blocked' && <p className="warn" role="alert">Your browser blocked copying. Select the message and copy it by hand.</p>}
    </div>
  );
}
