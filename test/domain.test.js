// The move to play.starsidemovers.com: share links, the carry-over fragment, and email links on either address.
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicOrigin, isOldHost, isGameHost, collectPrefs, moveHash, parseMoveHash, NEW_HOST } from '../client/src/domain.js';
import { publicBase } from '../server/signups.js';

test('share links use the new domain from either game address, and keep local origins locally', () => {
  assert.equal(publicOrigin({ hostname: 'starside-movers-game.onrender.com', origin: 'https://starside-movers-game.onrender.com' }, {}), 'https://' + NEW_HOST);
  assert.equal(publicOrigin({ hostname: NEW_HOST, origin: 'https://' + NEW_HOST }, {}), 'https://' + NEW_HOST);
  assert.equal(publicOrigin({ hostname: 'localhost', origin: 'http://localhost:5173' }, {}), 'http://localhost:5173');
  const copy = { hostname: 'starside-movers-next.onrender.com', origin: 'https://starside-movers-next.onrender.com' };
  assert.equal(publicOrigin(copy, {}), copy.origin);
  assert.ok(!isOldHost(copy.hostname) && isOldHost('starside-movers-game.onrender.com') && !isOldHost(NEW_HOST) && isGameHost(NEW_HOST) && !isGameHost('example.com'));
});
test('the move fragment carries preferences but never sign-in secrets, and only accepts well-formed input', () => {
  const store = new Map([['sm_char', 'atlas'], ['sm_custom_slots', '[{"name":"Ünï"}]'], ['sm_gate', 'SECRET'], ['sm_accts', 'SECRET'], ['other', 'x']]);
  const prefs = collectPrefs({ get length() { return store.size; }, key: (i) => [...store.keys()][i], getItem: (k) => store.get(k) });
  assert.deepEqual(Object.keys(prefs).sort(), ['sm_char', 'sm_custom_slots']);
  const back = parseMoveHash(moveHash(prefs, 'ABCD-EF23'));
  assert.deepEqual(back.prefs, prefs); assert.equal(back.link, 'ABCD-EF23');
  assert.equal(parseMoveHash(moveHash({ sm_gate: 'x', 'evil key': 'y', sm_ok: 'fine' }, 'nope')).link, '');
  assert.deepEqual(parseMoveHash(moveHash({ sm_gate: 'x', 'evil key': 'y', sm_ok: 'fine' }, '')).prefs, { sm_ok: 'fine' });
  assert.equal(parseMoveHash('#mv=!!!'), null); assert.equal(parseMoveHash('#other'), null);
});
test('email links follow the address the request came in on (both ours), else PUBLIC_URL', () => {
  const env = { PUBLIC_URL: 'https://play.starsidemovers.com' };
  assert.equal(publicBase('starside-movers-game.onrender.com', 'http', env), 'https://starside-movers-game.onrender.com');
  assert.equal(publicBase('play.starsidemovers.com', 'http', env), 'https://play.starsidemovers.com');
  assert.equal(publicBase('evil.example.net', 'https', env), 'https://play.starsidemovers.com', 'a spoofed Host header never reaches an email');
  assert.equal(publicBase('localhost:2567', 'http', {}), 'http://localhost:2567');
});
