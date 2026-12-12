import test from 'node:test';
import assert from 'node:assert/strict';
import { modeFor, buildCss, setProp, newEdits, loadEdits, parseTranslate, formatTranslate, cleanValue } from '../client/src/layout-css.js';

test('modeFor matches the three media conditions', () => {
  assert.equal(modeFor(390, 844), 'portrait');
  assert.equal(modeFor(844, 390), 'landscape');
  assert.equal(modeFor(1280, 800), 'web');
});
test('setProp builds and prunes, buildCss scopes per mode and cannot break out', () => {
  let e = setProp(newEdits(), 'portrait', '#a', 'font-size', '20px');
  e = setProp(e, 'portrait', '#a', 'color', 'red; } body { display:none');
  const css = buildCss(e);
  assert.match(css, /@media \(orientation: portrait\)/);
  assert.ok(!/body \{/.test(css) && !css.includes('}  body'));
  assert.ok(!/landscape|min-width/.test(css));
  e = setProp(setProp(e, 'portrait', '#a', 'font-size', ''), 'portrait', '#a', 'color', '');
  assert.equal(buildCss(e), '');
});
test('loadEdits tolerates junk and round-trips', () => {
  const e = setProp(newEdits(), 'web', '.x', 'translate', '1px 2px');
  assert.deepEqual(loadEdits(JSON.stringify({ modes: e })), e);
  assert.deepEqual(loadEdits('not json'), newEdits());
  assert.deepEqual(loadEdits({ web: { '.x': { 'bad prop!': 'a' } } }), newEdits());
});
test('translate helpers', () => {
  assert.deepEqual(parseTranslate('12px -4.5px'), [12, -4.5]);
  assert.deepEqual(parseTranslate('none'), [0, 0]);
  assert.equal(formatTranslate(1.234, 2), '1.2px 2px');
  assert.equal(cleanValue('a;{b}'), 'ab');
});

test('hidden hides only that element: children are revealed and the hide rule outranks everything', () => {
  const e = setProp(newEdits(), 'web', '#box', 'visibility', 'hidden');
  const css = buildCss(e);
  assert.match(css, /#box > \* \{\s*visibility: visible !important/);
  assert.match(css, /:not\(#_e4\) #box \{\s*visibility: hidden !important/);
  assert.ok(css.indexOf('#box > *') < css.indexOf(':not(#_e4) #box'));
  assert.ok(!/display/.test(css));
});

test('child combinators survive: an edit to "a > b" must not leak onto every b inside a', () => {
  const e = setProp(newEdits(), 'web', 'div.mv-pick > div.locker-actions:nth-of-type(2)', 'height', '33px');
  const css = buildCss(e);
  assert.ok(css.includes('div.mv-pick > div.locker-actions:nth-of-type(2)'));
  assert.ok(!/[{}]\s*[^{}]*<[^{}]*\{/.test(css));
});
