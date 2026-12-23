// i18n: the dictionaries line up, placeholders survive translation, and the lookup falls back to English / the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import en from '../client/src/lang/en.js';
import es from '../client/src/lang/es.js';
import fr from '../client/src/lang/fr.js';
import pt from '../client/src/lang/pt.js';
import { t, tr, setLang, getLang, detectLang, LANGS } from '../client/src/i18n.js';

const TRANSLATIONS = { es, fr, pt };
const vars = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
const tags = (s) => [...String(s).matchAll(/<\/?([a-z]+)/g)].map(m => m[1]).join(',');

test('es, fr, and pt have every key en has, and vice versa', () => {
  const enKeys = Object.keys(en).sort();
  for (const [code, dict] of Object.entries(TRANSLATIONS)) {
    assert.deepEqual(Object.keys(dict).sort(), enKeys, `${code} keys do not match en`);
    for (const k of enKeys) assert.ok(typeof dict[k] === 'string' && dict[k].length, `${code}.${k} is empty`);
  }
});

test('placeholders and inline markup are preserved in every translation', () => {
  for (const [code, dict] of Object.entries(TRANSLATIONS)) {
    for (const k of Object.keys(en)) {
      assert.equal(vars(dict[k]), vars(en[k]), `${code} placeholders differ for ${k}`);
      assert.equal(tags(dict[k]), tags(en[k]), `${code} markup differs for ${k}`);
    }
  }
});

test('every data-i18n key used in index.html exists', () => {
  const html = readFileSync(new URL('../client/index.html', import.meta.url), 'utf8');
  const keys = new Set();
  for (const m of html.matchAll(/data-i18n(?:-html)?="([^"]+)"/g)) keys.add(m[1]);
  for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) for (const p of m[1].split(',')) keys.add(p.split(':')[1]);
  assert.ok(keys.size > 100);
  for (const k of keys) assert.ok(k in en, `index.html uses unknown key ${k}`);
});

test('t(): current language, then English, then the fallback, then the key', () => {
  setLang('en', { persist: false });
  assert.equal(t('quick_play'), 'Quick Play');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(t('no.such.key', 'Default text'), 'Default text');
  setLang('es', { persist: false });
  assert.equal(getLang(), 'es');
  assert.equal(t('quick_play'), 'Partida rápida');
  assert.equal(t('no.such.key', 'Default text'), 'Default text');
  assert.equal(t('m.t.joined', '', { name: 'Rita' }), 'Rita se unió al equipo');
  assert.equal(t('m.t.joined'), '{name} se unió al equipo', 'unfilled placeholders stay visible');
  setLang('xx', { persist: false });
  assert.equal(getLang(), 'en', 'unknown codes fall back to English');
});

test('tr(): server sentences map by exact match and by pattern; unknown text passes through', () => {
  setLang('es', { persist: false });
  assert.equal(tr('Heavy box next. Heavy goes on the bottom.'), 'Ahora la caja pesada. Lo pesado va abajo.');
  assert.equal(tr('Walk to the box. Tap {ACT} to pick it up.'), 'Camina hasta la caja. Toca {ACT} para levantarla.');
  assert.equal(tr('Rita joined the crew'), 'Rita se unió al equipo');
  assert.equal(tr('Rita joined the crew (spectating this round)'), 'Rita se unió al equipo (mirando esta ronda)');
  assert.equal(tr('Waiting for 2 to get ready'), 'Esperando a que 2 estén listos');
  assert.equal(tr('Something the dictionary has never heard of'), 'Something the dictionary has never heard of');
  setLang('en', { persist: false });
  assert.equal(tr('Rita joined the crew'), 'Rita joined the crew');
});

test('every English tutorial line the server sends has a translation', () => {
  const src = readFileSync(new URL('../server/MoveRoom.js', import.meta.url), 'utf8');
  const lines = [...src.matchAll(/\{ text: '([^']+)', target:/g)].map(m => m[1]);
  assert.equal(lines.length, 6);
  for (const code of Object.keys(TRANSLATIONS)) {
    setLang(code, { persist: false });
    for (const l of lines) assert.notEqual(tr(l), l, `no ${code} translation for coach line: ${l}`);
  }
  setLang('en', { persist: false });
});

test('setLang persists the choice, and detectLang reads it back or the browser language', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    setLang('es');
    assert.equal(store.get('sm_lang'), 'es');
    setLang('en', { persist: false });
    assert.equal(store.get('sm_lang'), 'es', 'persist:false leaves the saved choice alone');
    assert.equal(detectLang(store.get('sm_lang'), 'en-US'), 'es', 'a saved choice wins over the browser');
    assert.equal(detectLang(null, 'es-MX'), 'es');
    assert.equal(detectLang(null, 'es'), 'es');
    assert.equal(detectLang(null, 'en-GB'), 'en');
    assert.equal(detectLang(null, 'est-EE'), 'en', 'not Spanish just because it starts with es');
    assert.equal(detectLang('fr', 'es-MX'), 'fr');
    assert.equal(detectLang('unavailable', 'es-MX'), 'es', 'an unknown saved code is ignored');
    assert.equal(detectLang(null, 'pt-BR'), 'pt');
    assert.equal(detectLang(null, undefined), 'en');
  } finally { delete globalThis.localStorage; setLang('en', { persist: false }); }
  assert.deepEqual(LANGS.map(l => l.id), ['en', 'es', 'fr', 'pt']);
});
