// Device link codes: one-time, five minutes, one live code per player.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLinkCode, redeemLinkCode } from '../server/social.js';
import { verifyToken, verifyAccount } from '../server/signups.js';

test('a link code signs a second device in once, as the same player', () => {
  const { code, ttl } = makeLinkCode('Link@X.io', 'Lin');
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/); assert.equal(ttl, 300);
  const j = redeemLinkCode(code.toLowerCase().replace('-', ' '));
  assert.equal(j.email, 'link@x.io'); assert.equal(j.name, 'Lin');
  assert.ok(verifyToken(j.email, j.token) && verifyAccount(j.email, j.account));
  assert.equal(redeemLinkCode(code), null, 'single use');
});
test('link codes expire after five minutes and a new code replaces the old one', () => {
  const now = Date.now(), a = makeLinkCode('b@x.io', 'B', { now });
  assert.equal(redeemLinkCode(a.code, { now: now + 5 * 60 * 1000 + 1 }), null);
  const c1 = makeLinkCode('c@x.io', 'C', { now }), c2 = makeLinkCode('c@x.io', 'C', { now });
  assert.equal(redeemLinkCode(c1.code, { now }), null, 'the first code was replaced');
  assert.ok(redeemLinkCode(c2.code, { now }));
  assert.equal(redeemLinkCode('', {}), null); assert.equal(redeemLinkCode('ZZZZ-ZZZZ'), null);
});
