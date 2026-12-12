// Layout editor core, free of the DOM so it can be unit tested: which device "mode" a window is in, and how the saved edits turn
// into CSS. Edits are kept per mode (web / phone portrait / phone landscape) as { selector: { cssProperty: value } } and come out
// as one @media block per mode, so a change made in a phone window never leaks onto the desktop page.

export const MODES = ['web', 'portrait', 'landscape'];
export const MODE_LABEL = { web: 'Web', portrait: 'Phone portrait', landscape: 'Phone landscape' };
/** the three conditions cover every window exactly once (portrait phone, landscape phone, everything else) */
export const MEDIA = {
  portrait: '(orientation: portrait) and (max-width: 600px)',
  landscape: '(orientation: landscape) and (max-height: 600px)',
  web: '(min-width: 601px) and (min-height: 601px)',
};

/** the mode a window of this size is in (same answer the media queries above give) */
export function modeFor(width, height) {
  if (height > width && width <= 600) return 'portrait';
  if (width >= height && height <= 600) return 'landscape';
  return 'web';
}

export const newEdits = () => ({ web: {}, portrait: {}, landscape: {} });

/** keep a value from breaking out of its declaration */
export const cleanValue = (v) => String(v).replace(/[;{}<>]/g, '').trim();
/** a selector comes from the page itself; refuse anything that could close the rule */
export const cleanSelector = (s) => String(s).replace(/[{};<]/g, '').trim();

/** "12px -4px" / "none" / "" → [x, y] in px */
export function parseTranslate(value) {
  if (!value || value === 'none') return [0, 0];
  const n = String(value).split(/\s+/).map(parseFloat);
  return [Number.isFinite(n[0]) ? n[0] : 0, Number.isFinite(n[1]) ? n[1] : 0];
}
export const formatTranslate = (x, y) => `${Math.round(x * 10) / 10}px ${Math.round(y * 10) / 10}px`;

/** Turn edits into CSS. modes limits the output (default: every mode that has edits). Every declaration is !important so it wins
 *  over the game's own rules without hunting for their specificity. */
/** three never-matching :not(#id) terms: +3 ids of specificity, so an edit also beats the game's heavily qualified !important rules */
const BOOST = ':not(#_e1):not(#_e2):not(#_e3)';
export function buildCss(edits, modes = MODES) {
  const blocks = [];
  for (const mode of modes) {
    const rules = edits?.[mode];
    if (!rules) continue;
    const lines = [], reveal = [], hide = [];
    for (const selector of Object.keys(rules).sort()) {
      const props = rules[selector], sel = cleanSelector(selector);
      const hidden = props.visibility === 'hidden';
      const decls = Object.keys(props).filter(p => props[p] !== '' && props[p] != null && !(hidden && p === 'visibility')).sort().map(p => `    ${p}: ${cleanValue(props[p])} !important;`);
      if (decls.length) lines.push(`  ${BOOST} ${sel} {\n${decls.join('\n')}\n  }`);
      // "hidden" hides only that element: its box keeps its room in the layout and whatever is inside it stays visible
      if (hidden) { reveal.push(`  ${BOOST} ${sel} > * {\n    visibility: visible !important;\n  }`); hide.push(`  ${BOOST}:not(#_e4) ${sel} {\n    visibility: hidden !important;\n  }`); }
    }
    lines.unshift(...reveal); lines.push(...hide);
    if (lines.length) blocks.push(`/* ${MODE_LABEL[mode]} */\n@media ${MEDIA[mode]} {\n${lines.join('\n')}\n}`);
  }
  return blocks.join('\n\n');
}

/** how many edited elements and properties are stored (for the toolbar badge) */
export function countEdits(edits, mode) {
  const rules = edits?.[mode] || {};
  let props = 0;
  for (const s of Object.keys(rules)) props += Object.keys(rules[s]).length;
  return { elements: Object.keys(rules).length, props };
}

/** set (or with value '' clear) one property; empty rules are pruned. Returns a new edits object. */
export function setProp(edits, mode, selector, prop, value) {
  const next = JSON.parse(JSON.stringify(edits || newEdits()));
  for (const m of MODES) next[m] = next[m] || {};
  const rule = next[mode][selector] || (next[mode][selector] = {});
  if (value === '' || value == null) delete rule[prop]; else rule[prop] = String(value);
  if (!Object.keys(rule).length) delete next[mode][selector];
  return next;
}

/** read edits back from storage, tolerating anything that is not the shape we wrote */
export function loadEdits(raw) {
  const out = newEdits();
  try {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    for (const m of MODES) {
      const rules = data?.modes?.[m] ?? data?.[m];
      if (!rules || typeof rules !== 'object') continue;
      for (const [selector, props] of Object.entries(rules)) {
        if (!props || typeof props !== 'object') continue;
        for (const [p, v] of Object.entries(props)) if (/^[a-z-]+$/.test(p) && (typeof v === 'string' || typeof v === 'number')) (out[m][selector] ||= {})[p] = String(v);
      }
    }
  } catch { /* corrupt storage: start clean */ }
  return out;
}

/** a CSS-ish selector for an element that is likely to survive re-renders: ids win, volatile state classes are ignored.
 *  `el` only needs the bits of the DOM we use, which lets this be tested with plain objects. */
const STATE_CLASS = /^(on|off|active|selected|open|opened|closed|hidden|show|shown|disabled|current|focus|focused|hover|pressed|is-|has-|jmi-ed)/;
const VOLATILE_ID = /\d{4,}|[0-9a-f]{8}-[0-9a-f]{4}/i;
export function selectorFor(el, isUnique, esc = (s) => s) {
  const parts = [];
  for (let n = el; n && n.localName && n.localName !== 'html'; n = n.parentElement) {
    if (n.id && !VOLATILE_ID.test(n.id)) { parts.unshift(`#${esc(n.id)}`); if (isUnique(parts.join(' > '))) return parts.join(' > '); break; }
    let part = n.localName;
    const cls = [...(n.classList || [])].filter(c => !STATE_CLASS.test(c)).slice(0, 2);
    if (cls.length) part += cls.map(c => `.${esc(c)}`).join('');
    const sibs = n.parentElement ? [...n.parentElement.children].filter(s => s.localName === n.localName) : [];
    if (sibs.length > 1) part += `:nth-of-type(${sibs.indexOf(n) + 1})`;
    parts.unshift(part);
    if (isUnique(parts.join(' > '))) return parts.join(' > ');
  }
  return parts.join(' > ');
}
