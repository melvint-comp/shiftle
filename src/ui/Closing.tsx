import { useEffect, useRef } from 'react';
import type { Closing as ClosingState } from '../store';
import { listNames } from '../words';
import { Message } from './Message';

/** The step that's easy to forget: telling people where they stand. */
export function Closing({ closing, onUndo, onDone }: { closing: ClosingState; onUndo: () => void; onDone: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { notes, before, text, links, behind } = closing;
  useEffect(() => heading.current?.focus(), [text]);

  return (
    <section className="panel settled" aria-labelledby="closing-title">
      <h2 id="closing-title" ref={heading} tabIndex={-1}>{text}</h2>
      {notes.length > 0 && (
        <>
          <p className="lead">Let {notes.length === 1 ? 'one person' : `${notes.length} people`} know, so nobody is left wondering which shift to work.</p>
          {behind && links && <p className="warn">We couldn't update the links for {listNames(links.names)}, so they may not say it's confirmed. These messages will.</p>}
          <ul className="asks">
            {notes.map((note) => (
              <li key={note.name + note.text} className="ask">
                <h3>{note.name}</h3>
                <Message to={note.name} text={note.text} />
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="row">
        <button type="button" className="main" onClick={onDone}>{notes.length ? "I've told everyone" : 'Done'}</button>
        {before && <button type="button" className="quiet" onClick={onUndo}>Undo the rota change</button>}
      </div>
    </section>
  );
}
