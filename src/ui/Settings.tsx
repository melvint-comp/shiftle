import { useEffect, useRef, useState } from 'react';
import { type Look, type Tone, chooseLook, chooseStill, chooseTone, currentLook, currentTone, isStill } from '../look';

const LOOKS: { id: Look; name: string; about: string }[] = [
  { id: 'planner', name: 'Wall planner', about: 'Bold colours, like the planner on a staffroom wall.' },
  { id: 'office', name: 'Office formal', about: 'Black, white and grey, with a strict grid.' },
];
const TONES: { id: Tone; name: string }[] = [
  { id: 'device', name: 'Same as this device' }, { id: 'light', name: 'Light' }, { id: 'dark', name: 'Dark' },
];
const ROWS = ['e e', ' ll', 'n n', 'le '];

/** A small drawing of the rota, in that design's own colours. */
const Sample = ({ look, dark }: { look: Look; dark: boolean }) => (
  <span className="sample" data-look={look} data-tone={dark ? 'dark' : 'light'} aria-hidden="true">
    <span className="sample-title" />
    <span className="sample-board">
      {ROWS.flatMap((row, r) => [...row].map((s, i) => <span key={`${r}${i}`} className={`sample-${s === ' ' ? 'off' : s}`} />))}
    </span>
  </span>
);

export function Settings({ onDelete }: { onDelete?: () => void }) {
  const [look, setLook] = useState(currentLook);
  const [tone, setTone] = useState(currentTone);
  const [still, setStill] = useState(isStill);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <>
      <div className="intro small">
        <h1 ref={heading} tabIndex={-1}>Settings</h1>
        <p>These apply to this browser only.</p>
      </div>
      <div className="setup settings">
        <section className="block" aria-labelledby="design-title">
          <div>
            <h2 id="design-title">Design</h2>
            <p className="about">Changes how everything looks. Your rota and the way it works stay the same.</p>
          </div>
          <div className="looks">
            {LOOKS.map(({ id, name, about }) => (
              <button type="button" key={id} className="look" aria-pressed={look === id} onClick={() => { chooseLook(id); setLook(id); }}>
                <Sample look={id} dark={tone === 'dark' || (tone === 'device' && matchMedia('(prefers-color-scheme: dark)').matches)} />
                <span className="look-name">{name}{look === id && <span className="look-on">In use</span>}</span>
                <span className="look-about">{about}</span>
              </button>
            ))}
          </div>
        </section>
        {look === 'office' && (
          <section className="block" aria-labelledby="tone-title">
            <div>
              <h2 id="tone-title">Light or dark</h2>
              <p className="about">For Office formal only.</p>
            </div>
            <div className="tones" role="radiogroup" aria-labelledby="tone-title">
              {TONES.map(({ id, name }) => (
                <label key={id} className="tick-row">
                  <input type="radio" name="tone" checked={tone === id} onChange={() => { chooseTone(id); setTone(id); }} />
                  {name}
                </label>
              ))}
            </div>
          </section>
        )}
        <section className="block" aria-labelledby="movement-title">
          <div>
            <h2 id="movement-title">Movement</h2>
            <p className="about">Short animations, such as the red line drawing itself. If your device is set to reduce motion, they stay off.</p>
          </div>
          <label className="tick-row">
            <input type="checkbox" checked={!still} onChange={(e) => { chooseStill(!e.target.checked); setStill(!e.target.checked); }} />
            Show movement
          </label>
        </section>
        {onDelete && (
          <section className="block" aria-labelledby="data-title">
            <div>
              <h2 id="data-title">Your rota</h2>
              <p className="about">It's kept in this browser and nowhere else. Delete it if other people use this computer.</p>
            </div>
            <button type="button" className="quiet" onClick={onDelete}>Delete my rota from this browser</button>
          </section>
        )}
      </div>
    </>
  );
}
