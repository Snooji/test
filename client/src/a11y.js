// Accessibility settings that change how the whole game looks: colour assist, text size, reduced motion.
// Everything is stored in localStorage (sm_cb, sm_text, sm_motion) and an inline script in index.html applies the same attributes
// before the first paint; this module is the single place that knows what each choice means (pure, so it is unit-tested).

export const CB_MODES = [
  { id: 'off', label: 'Off' },
  { id: 'rg', label: 'Deuteranopia / Protanopia (red-green)' },
  { id: 'tri', label: 'Tritanopia (blue-yellow)' },
];
export const TEXT_SIZES = [
  { id: 'normal', label: 'Normal', scale: 1 },
  { id: 'large', label: 'Large', scale: 1.15 },
  { id: 'xl', label: 'Extra large', scale: 1.3 },
];

/** team colours (Orange, Teal, Purple by default). Colour assist swaps them for ones that stay apart for that kind of colour vision. */
const TEAMS = {
  off: ['#ff8a3d', '#2ec4b6', '#a66cff'],
  rg: ['#e69f00', '#56b4e9', '#cc79a7'],   // Okabe-Ito orange / sky blue / reddish purple
  tri: ['#ff6b6b', '#2ec4b6', '#e8e8e8'],  // red / teal / near-white: no blue-vs-green or yellow-vs-violet pairs
};
/** a shape for each team: colour is never the only way to tell teams apart when assist is on */
export const TEAM_MARKS = ['●', '▲', '■'];
/** good / warning / bad, for the energy bar, safe-danger readouts and markers */
const STATUS = {
  off: { good: '#55ffcc', warn: '#ffd166', bad: '#ff4d5e' },
  rg: { good: '#56b4e9', warn: '#f0e442', bad: '#d55e00' },
  tri: { good: '#5fd068', warn: '#ffb347', bad: '#ff4d5e' },
};

/** the live team colour list: mutated in place so everything that imported it sees the change */
export const TEAM_COLORS = [...TEAMS.off];

export const readPref = (k, d) => { try { return localStorage.getItem('sm_' + k) ?? d; } catch { return d; } };
export const normCb = (v) => (CB_MODES.some(m => m.id === v) ? v : 'off');
export const normText = (v) => (TEXT_SIZES.some(m => m.id === v) ? v : 'normal');
export const textScale = (v) => TEXT_SIZES.find(m => m.id === normText(v)).scale;
/** reduced motion: the saved choice, else what the system asks for */
export function reducedMotion(saved, systemPrefers) { return (saved === 'on' || saved === 'off' ? saved : systemPrefers ? 'on' : 'off') === 'on'; }

export const teamPalette = (mode) => TEAMS[normCb(mode)];
export const statusPalette = (mode) => STATUS[normCb(mode)];

let mode = 'off';
export const colourAssist = () => mode;
export const assistOn = () => mode !== 'off';
export const status = () => STATUS[mode];
/** "▲ Teal" style prefix for the team shape when colour assist is on, else '' */
export const teamMark = (t) => (assistOn() && t ? TEAM_MARKS[t - 1] + ' ' : '');

/** switch colour assist: updates the live colours and the root attribute the CSS keys off */
export function setColourAssist(m) {
  mode = normCb(m);
  TEAM_COLORS.splice(0, TEAM_COLORS.length, ...TEAMS[mode]);
  const r = document.documentElement;
  if (mode === 'off') r.removeAttribute('data-cb'); else r.setAttribute('data-cb', mode);
  return mode;
}
export function setTextSize(v) {
  const id = normText(v), r = document.documentElement;
  if (id === 'normal') r.removeAttribute('data-text'); else r.setAttribute('data-text', id);
  r.style.setProperty('--ts', String(textScale(id)));
  return id;
}
