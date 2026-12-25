/** How the app looks on this device. public/look.js applies the same choices before the page is drawn. */
export type Look = 'planner' | 'office';
export type Tone = 'device' | 'light' | 'dark';

const page = document.documentElement;
const darkDevice = matchMedia('(prefers-color-scheme: dark)');

const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch { /* Storage is blocked. The choice lasts until the page closes. */ }
};

let look: Look = page.dataset.look === 'office' ? 'office' : 'planner';
const savedTone = recall('smallest-ask:tone');
let tone: Tone = savedTone === 'light' || savedTone === 'dark' ? savedTone : 'device';

/** Only the office design has a dark version. */
function apply() {
  const dark = tone === 'dark' || (tone === 'device' && darkDevice.matches);
  if (look === 'office') {
    page.dataset.look = 'office';
    page.dataset.tone = dark ? 'dark' : 'light';
  } else {
    delete page.dataset.look;
    delete page.dataset.tone;
  }
  document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content =
    look === 'planner' ? '#dde7ec' : dark ? '#181818' : '#ffffff';
}
darkDevice.addEventListener('change', apply);

export const currentLook = () => look;
export function chooseLook(next: Look) {
  look = next;
  keep('smallest-ask:look', next === 'office' ? 'office' : null);
  apply();
}

export const currentTone = () => tone;
export function chooseTone(next: Tone) {
  tone = next;
  keep('smallest-ask:tone', next === 'device' ? null : next);
  apply();
}

export const isStill = () => page.dataset.still === 'yes';
export function chooseStill(still: boolean) {
  if (still) page.dataset.still = 'yes';
  else delete page.dataset.still;
  keep('smallest-ask:still', still ? 'yes' : null);
}

/** Smooth scrolling is movement too. */
export const scrolling = (): ScrollBehavior =>
  isStill() || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
