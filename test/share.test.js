import test from 'node:test';
import assert from 'node:assert/strict';
import { inviteLink, roomFromInput, firstName, rematchText, cardModel } from '../shared/share.js';

test('invite link is https origin + ?room=', () => {
  assert.equal(inviteLink('https://justmoveit.example', '/', 'abc123'), 'https://justmoveit.example/?room=abc123');
  assert.equal(inviteLink('https://x.io/', '/', 'r1', 'tw 1!'), 'https://x.io/?room=r1&ref=tw1');
  assert.equal(roomFromInput('https://x.io/?room=abc&ref=z'), 'abc');
  assert.equal(roomFromInput(' abc '), 'abc');
});
test('first names only, no emails', () => {
  assert.equal(firstName('Sam Smith'), 'Sam');
  assert.equal(firstName('sam@example.com'), 'Mover');
  assert.equal(firstName(''), 'Mover');
});
test('rematch wording', () => {
  assert.equal(rematchText({ daily: '2026-12-04', humans: 1, readyN: 0 }).button, 'Play today’s house again');
  assert.equal(rematchText({ humans: 1, readyN: 0 }).button, 'Rematch');
  assert.equal(rematchText({ humans: 1, readyN: 0 }).votes, '');
  const r = rematchText({ humans: 4, readyN: 3, ready: true });
  assert.equal(r.votes, '3/4 want a rematch'); assert.equal(r.button, 'Ready (3/4)');
  assert.equal(rematchText({ humans: 4, readyN: 1 }).button, 'Rematch (1/4)');
});
test('card model strips personal data', () => {
  const results = { players: [{ id: 'a', name: 'Ann Lee', score: 120, loaded: 7 }, { id: 'b', name: 'bob@x.com', score: 90, loaded: 3 }, { id: 'c', name: 'Bot', bot: true, score: 1, loaded: 0 }] };
  const m = cardModel({ results, myId: 'a', level: { name: 'Elm St', code: 'K7' }, xp: { a: 55 }, tally: { a: { pieces: 7 } } });
  assert.deepEqual([m.place, m.of, m.score, m.xp, m.pieces, m.code], [1, 3, 120, 55, 7, 'House K7']);
  assert.deepEqual(m.crew, ['Ann', 'Mover']);
});
