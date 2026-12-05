// Lightweight i18n. English is the default and lives in the DOM / source as the fallback, so nothing breaks if this fails.
//   t(key, fallback, vars)  -> text for the current language ({name} placeholders filled from vars)
//   tr(text)                -> translate an English sentence made by the server or by code (exact match, then {placeholder} patterns)
//   setLang(code) / getLang() / applyDom(root)
// Static HTML is translated by data-i18n="key" (textContent), data-i18n-html="key" (innerHTML, for lines with <b>/<kbd>)
// and data-i18n-attr="aria-label:key,placeholder:key". Dictionaries: lang/en.js and lang/es.js (same keys).
import en from './lang/en.js';
import es from './lang/es.js';
import fr from './lang/fr.js';
import pt from './lang/pt.js';

export const LANGS = [{ id: 'en', name: 'English' }, { id: 'es', name: 'Español' }, { id: 'fr', name: 'Français' }, { id: 'pt', name: 'Português' }];
const DICTS = { en, es, fr, pt };
const KEY = 'sm_lang';
let lang = 'en';
const listeners = new Set();

/** the language to start in: a saved choice, else Spanish for Spanish browsers, else English (pure, so it is unit-tested) */
export function detectLang(stored, nav) {
  if (stored && Object.hasOwn(DICTS, stored)) return stored;
  const preferred = String(nav || '').toLowerCase().split(/[-_]/)[0];
  return LANGS.some(language => language.id === preferred) ? preferred : 'en';
}

const fill = (s, vars) => (vars ? String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? vars[k] : m)) : s);

export function t(key, fallback, vars) {
  const v = DICTS[lang]?.[key] ?? DICTS.en[key] ?? fallback ?? key;
  return fill(v, vars);
}
export const getLang = () => lang;

// ---- server / code sentences: English text -> key, by exact match or by pattern ----
let exact = null, patterns = null;
const cache = new Map();
function build() {
  exact = new Map(); patterns = [];
  for (const [k, v] of Object.entries(DICTS.en)) {
    if (!k.startsWith('m.')) continue;
    if (/\{\w+\}/.test(v)) {
      const names = []; let re = '';
      for (const part of v.split(/(\{\w+\})/)) {
        const mm = /^\{(\w+)\}$/.exec(part);
        if (mm) { names.push(mm[1]); re += '([\\s\\S]+?)'; } else re += part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      }
      patterns.push({ k, names, re: new RegExp('^' + re + '$') });
    }
    exact.set(v, k);
  }
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);
}
export function tr(text) {
  if (lang === 'en' || typeof text !== 'string' || !text) return text;
  const hit = cache.get(text);
  if (hit !== undefined) return hit;
  if (!exact) build();
  let out = text;
  const k = exact.get(text);
  if (k) out = t(k, text);
  else for (const p of patterns) {
    const m = p.re.exec(text);
    if (m) { const vars = {}; p.names.forEach((n, i) => { vars[n] = m[i + 1]; }); out = t(p.k, text, vars); break; }
  }
  if (cache.size > 500) cache.clear();
  cache.set(text, out);
  return out;
}

// ---- the DOM ----
const touched = new WeakSet();
export function applyDom(root) {
  if (typeof document === 'undefined') return;
  root = root || document;
  try {
    for (const el of root.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-attr]')) {
      // English is whatever the HTML says; only touch a node once we have to (a non-English language, or switching back)
      if (lang === 'en' && !touched.has(el)) continue;
      touched.add(el);
      const k = el.getAttribute('data-i18n'), h = el.getAttribute('data-i18n-html'), a = el.getAttribute('data-i18n-attr');
      if (k) { const v = t(k, el.textContent); if (el.textContent !== v) el.textContent = v; }
      if (h) { const v = t(h, el.innerHTML); if (el.innerHTML !== v) el.innerHTML = v; }
      if (a) for (const pair of a.split(',')) { const [attr, key] = pair.split(':'); if (attr && key) el.setAttribute(attr, t(key, el.getAttribute(attr) || '')); }
    }
    for (const sel of root.querySelectorAll('select[data-lang-select]')) sel.value = lang;
  } catch (e) { /* English stays: i18n must never break the page */ }
}

export function setLang(code, { persist = true } = {}) {
  lang = Object.hasOwn(DICTS, code) ? code : 'en';
  cache.clear();
  if (persist) { try { localStorage.setItem(KEY, lang); } catch {} }
  if (typeof document !== 'undefined') { document.documentElement.lang = lang; applyDom(document); }
  for (const f of listeners) { try { f(lang); } catch {} }
  return lang;
}
/** run a callback whenever the language changes (to re-render dynamic text) */
export const onLang = (f) => { listeners.add(f); return () => listeners.delete(f); };

/** choose the starting language from storage / the browser; call once on load */
export function initLang() {
  let stored = null;
  try { stored = localStorage.getItem(KEY); } catch {}
  const nav = typeof navigator !== 'undefined' ? (navigator.language || (navigator.languages || [])[0]) : '';
  return setLang(detectLang(stored, nav), { persist: false });
}
