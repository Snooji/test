// Email gate + everything that touches the signup list: consent, confirm/unsubscribe links,
// funnel events, client error reports, the admin dashboard and the daily leaderboard API.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { isContractKey, SHOP_SUITS, suitCredits } from '../shared/logic.js';
import { sendMail, confirmEmail, codeEmail, mailerEnabled } from './mailer.js';
/** swappable in tests (so no real email goes out) */
export const mail = { send: sendMail, enabled: mailerEnabled };
/** set by the server: called after each sign-in with the contact's consent record (Ops/Wix sync) */
export const signupHooks = { onSignin: null };
/** Sign-in codes waiting to be typed in: email → { name, hash, exp, tries }. Lost on restart (they just ask for a new one). */
const pendingCodes = new Map();
const CODE_TTL = 15 * 60_000, CODE_TRIES = 5;
const hashCode = (email, code) => crypto.createHmac('sha256', SECRET).update('code:' + email + ':' + code).digest('hex');
const codesPerEmail = limiter(5, 3600_000); // at most 5 code emails an hour to one address: no inbox flooding
import { clientIp, limiter, privatePage, adminSession, adminKeyOk, adminEnabled, adminCookie, adminLogoutCookie, sameOrigin, isProd } from './security.js';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 }); // only this server's user can read the data folder

function loadSecret() {
  if (process.env.GATE_SECRET) return process.env.GATE_SECRET;
  const f = path.join(DATA_DIR, 'secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();
/** secret for friend codes (never leaves the server) */
export const friendSecret = () => SECRET;

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;

// throwaway inbox services: not real customers
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'getnada.com', 'sharklasers.com', 'dispostable.com', 'throwawaymail.com', 'maildrop.cc', 'fakeinbox.com', 'mintemail.com', 'mohmal.com', 'emailondeck.com', 'tempail.com', 'burnermail.io', 'spamgourmet.com']);
const mxCache = new Map();
const withTimeout = (p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), 3000))]);
// safety: if this server can't even resolve gmail.com's mail servers, DNS is broken here, so never block anyone
let dnsWorks = null;
const dnsHealthy = () => (dnsWorks ??= withTimeout(dns.resolveMx('gmail.com')).then(r => r.length > 0, () => false).then(ok => {
  if (!ok) console.warn('⚠️ DNS lookups are failing on this server: the "can this email receive mail" check is switched off.');
  return ok;
}));
/** can this domain receive email? MX records, or an A record (RFC 5321 fallback). On unless EMAIL_MX_CHECK=off. Fails open. */
async function domainTakesMail(domain) {
  if (process.env.EMAIL_MX_CHECK === 'off') return true;
  if (mxCache.has(domain)) return mxCache.get(domain);
  if (!(await dnsHealthy())) return true;
  const gone = (err) => ['ENOTFOUND', 'ENODATA', 'ENOTIMP'].includes(err?.code);
  let ok = true;
  try {
    const mx = await withTimeout(dns.resolveMx(domain));
    ok = mx.some(r => r.exchange && r.exchange !== '.');
  } catch (err) {
    if (gone(err)) {
      try { ok = (await withTimeout(dns.resolve4(domain))).length > 0; } catch (e2) { ok = !gone(e2); }
    }
  }
  mxCache.set(domain, ok);
  return ok;
}
// Names show to other players (some of them children), so rude ones are refused and the default name is used.
// STRONG is matched anywhere, even spaced out or stretched ("f u u c k"); WORDS only as whole words, so Dickens and Yoshitaka pass.
const STRONG = /f+u+c+k+|n+i+g{2,}(e+r|a)|f+a+g{2,}o+t|c+u+n+t+|b+i+t+c+h+|a+s{2,}h+o+l+e|m+o+t+h+e+r+f|p+e+n+i+s|v+a+g+i+n+a|w+h+o+r+e/;
const WORDS = /^(ass|arse|cock|cum|dick|fag|kkk|nazi|piss|porn|rape|sex|shit|slut|tit)(s|es|y|head|ty)?$/;
const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i' };
export function rudeName(name) {
  const plain = String(name).normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  return [plain, plain.replace(/[013457@$!]/g, c => LEET[c])].some(s =>
    STRONG.test(s.replace(/[^a-z]/g, '')) || s.split(/[^a-z]+/).some(w => WORDS.test(w)));
}
export const cleanName = (n) => { const s = String(n || '').replace(/[<>]/g, '').trim().slice(0, 16); return rudeName(s) ? '' : s; };
export const cleanEmail = (e) => String(e || '').trim().toLowerCase().slice(0, 254);

const sign = (purpose, email) => crypto.createHmac('sha256', SECRET).update(purpose + ':' + cleanEmail(email)).digest('hex').slice(0, 32);
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/** play token. 'v2': tokens from before emails were verified (handed to anyone who typed an address) no longer work. */
export function tokenFor(email) {
  return sign('play2', email);
}
export function verifyToken(email, token) { return !!email && !!token && same(tokenFor(email), token); }
/** Account token: given only to whoever first signed up with this email (or proved it from a link in our email). The play
 *  token above is handed to anyone who types an email at the gate, so on its own it can't change that person's settings. */
export const accountToken = (email) => sign('acct', email);
export const verifyAccount = (email, token) => !!email && !!token && same(accountToken(email), String(token));
export const unsubToken = (email) => sign('unsub', email);
export const confirmToken = (email) => sign('confirm', email);

const limiters = new Map(); // one sliding-window limiter per kind, keyed by visitor IP; memory is swept (server/security.js)
function limited(kind, req, max, windowMs = 3600_000) {
  if (!limiters.has(kind)) limiters.set(kind, limiter(max, windowMs));
  return !limiters.get(kind).hit(clientIp(req));
}
const badKeys = limiter(10, 15 * 60_000); // wrong admin / webhook keys: 10 per 15 minutes per visitor, then locked out
/** credentials sent in headers (never in the URL, which ends up in logs): x-sm-email + x-sm-token (+ x-sm-account) */
const creds = (req) => ({ email: cleanEmail(req.get('x-sm-email') ?? req.body?.email), token: String(req.get('x-sm-token') ?? req.body?.token ?? ''), account: String(req.get('x-sm-account') ?? req.body?.account ?? '') });

const EVENTS = new Set(['visit', 'gate_view', 'home_view', 'solo_click', 'create_click', 'join_click', 'quickplay_click', 'tutorial_start', 'tutorial_done', 'share_click', 'install', 'feedback_up', 'feedback_down', 'book_click_home', 'book_click_results', 'book_click_gate',
  // the redesign brief's funnel (names only: never an email or a name)
  'game_opened', 'main_menu_viewed', 'registration_started', 'registration_completed', 'newsletter_opted_in', 'training_started', 'training_completed',
  'matchmaking_started', 'matchmaking_cancelled', 'matchmaking_ai_fallback', 'match_started', 'match_completed', 'rematch_selected', 'crew_created', 'friend_invited',
  'referral_joined', 'reward_earned', 'reward_claimed', 'moving_interest_submitted', 'estimate_requested', 'job_board_viewed', 'locker_viewed', 'record_viewed', 'rewards_viewed', 'settings_viewed',
  'guest_match_started', 'variant_a', 'variant_b']);
/** onboarding version (brief §7): 'required' = hire form before the first match (A), 'after-first' = one guest match first (B),
 *  'ab' = each device gets A or B once. Set ONBOARDING on the server; default 'required'. */
export const onboarding = () => (['required', 'after-first', 'ab'].includes(process.env.ONBOARDING) ? process.env.ONBOARDING : 'required');
export const guestsAllowed = () => onboarding() !== 'required';
/** guest pass for an unregistered player's rounds (nothing about them is stored) */
export const guestToken = (id) => sign('guest', id);
export const verifyGuest = (id, token) => /^g_[a-z0-9]{12}$/.test(String(id || '')) && !!token && same(guestToken(id), String(token));
const cleanTag = (v, n) => String(v ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, n) || null;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** where links in emails point: PUBLIC_URL, unless the request came in on one of our own known addresses (the game answers on the new domain and the original Render one) */
export const KNOWN_HOSTS = () => new Set(['play.starsidemovers.com', ...String(process.env.PUBLIC_HOSTS || '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean), ...(() => { try { return [new URL(process.env.PUBLIC_URL).host.toLowerCase()]; } catch { return []; } })()]);
export const publicBase = (host, proto, env = process.env) => {
  const own = String(host || '').toLowerCase();
  if (own && (KNOWN_HOSTS().has(own) || /\.onrender\.com$/.test(own))) return `${/localhost|127\.0\.0\.1/.test(own) ? proto : 'https'}://${own}`;
  return (env.PUBLIC_URL || `${proto}://${host}`).replace(/\/$/, '');
};
const baseUrl = (req) => publicBase(req.get('host'), req.protocol);
const page = (title, body) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#0b0820;color:#f4f1ff;display:grid;place-items:center;min-height:100vh;padding:16px;box-sizing:border-box}
.c{max-width:640px;background:#1a1440;border:2px solid #3a3170;border-radius:20px;padding:24px}a{color:#55ffcc}h1{margin-top:0}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border-bottom:1px solid #3a3170;padding:6px;text-align:left}.n{text-align:right;font-variant-numeric:tabular-nums}
.btn{display:inline-block;background:#6b4dff;color:#fff;padding:10px 16px;border-radius:12px;text-decoration:none;font-weight:700}</style></head><body><div class="c">${body}</div></body></html>`;

export function signupRoutes(app, express, store) {
  const json = express.json({ limit: '4kb' });

  app.post('/api/signup', json, async (req, res) => {
    const name = cleanName(req.body?.name);
    const email = cleanEmail(req.body?.email);
    const marketing = req.body?.marketing === true; // opt-in only: the unticked box on the hire form means no emails
    const attrib = { variant: ['A', 'B'].includes(req.body?.variant) ? req.body.variant : null, sid: cleanTag(req.body?.sid, 32), ref: cleanTag(req.body?.ref, 40) };
    if (!name) return res.status(400).json({ error: 'Please enter your mover name.' });
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Please enter a valid email.' });
    const domain = email.split('@')[1];
    if (DISPOSABLE.has(domain)) return res.status(400).json({ error: 'Please use your real email, not a throwaway inbox.' });
    if (!(await domainTakesMail(domain))) return res.status(400).json({ error: 'That email address can’t receive mail. Check for typos.' });
    if (limited('signup', req, 30)) return res.status(429).json({ error: 'Too many signups, try later.' });
    try {
      // Verified sign-in: a device that already proved this email (it holds the account token) goes straight in; anyone else
      // gets a 6-digit code by email first, so typing someone's email doesn't get you their mover, stats or our newsletter.
      if (mail.enabled() && !verifyAccount(email, req.get('x-sm-account') ?? req.body?.account ?? '')) {
        if (!codesPerEmail.hit(email) || limited('code', req, 20)) return res.status(429).json({ error: 'Too many codes sent. Check your inbox (and spam), or try again in an hour.' });
        const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
        pendingCodes.set(email, { name, marketing, attrib, hash: hashCode(email, code), exp: Date.now() + CODE_TTL, tries: 0 });
        for (const [k, v] of pendingCodes) if (v.exp < Date.now()) pendingCodes.delete(k);
        await mail.send({ to: email, ...codeEmail({ name, code, playUrl: baseUrl(req) }) });
        store.event('code_sent').catch(() => {});
        return res.json({ verify: true, email });
      }
      return finishSignin(req, res, { name, email, marketing, attrib, verified: mail.enabled() });
    } catch (err) {
      store.logError({ where: 'signup', message: err.message, stack: err.stack, ua: req.get('user-agent') }).catch(() => {});
      res.status(500).json({ error: 'Could not send your code. Please try again.' });
    }
  });

  // what the client needs to know before anyone signs in (no secrets)
  app.get('/api/config', (_req, res) => res.json({ onboarding: onboarding(), test: process.env.JMI_TEST === '1' }));
  // a guest pass for one introductory round (onboarding version B); nothing is stored about guests
  app.post('/api/guest', json, (req, res) => {
    if (!guestsAllowed()) return res.status(403).json({ error: 'Clock in first.' });
    if (limited('guest', req, 30)) return res.status(429).json({ error: 'Too many tries, wait a bit.' });
    const guest = 'g_' + crypto.randomBytes(9).toString('base64').toLowerCase().replace(/[^a-z0-9]/g, '').padEnd(12, '0').slice(0, 12);
    res.json({ guest, token: guestToken(guest) });
  });

  app.post('/api/verify', json, async (req, res) => {
    const email = cleanEmail(req.body?.email), code = String(req.body?.code ?? '').replace(/\D/g, '');
    if (limited('verify', req, 60)) return res.status(429).json({ error: 'Too many tries. Wait a bit and try again.' });
    const p = pendingCodes.get(email);
    if (!p || p.exp < Date.now()) { pendingCodes.delete(email); return res.status(400).json({ error: 'That code expired. Tap “Send a new code”.' }); }
    if (++p.tries > CODE_TRIES) { pendingCodes.delete(email); return res.status(400).json({ error: 'Too many wrong codes. Tap “Send a new code”.' }); }
    if (code.length !== 6 || !same(p.hash, hashCode(email, code))) return res.status(400).json({ error: `That code isn’t right. ${CODE_TRIES - p.tries} tr${CODE_TRIES - p.tries === 1 ? 'y' : 'ies'} left.` });
    pendingCodes.delete(email);
    try { return await finishSignin(req, res, { name: p.name, email, marketing: !!p.marketing, attrib: p.attrib, verified: true }); } catch (err) {
      store.logError({ where: 'verify', message: err.message, stack: err.stack, ua: req.get('user-agent') }).catch(() => {});
      res.status(500).json({ error: 'Could not sign you in. Please try again.' });
    }
  });

  /** the email is proven (or verification is off): save the sign-up and hand out the play + account tokens */
  async function finishSignin(req, res, { name, email, marketing, verified, attrib = {} }) {
    {
      const { isNew } = await store.upsertSignup({ name, email, marketing, ...attrib });
      if (signupHooks.onSignin) { const [row] = (await store.listSignups()).filter(r => r.email === email); if (row) signupHooks.onSignin({ email, name: row.name, newsletter: !!(row.marketing && !row.unsubscribed), consent_at: row.consent_at || null, consent_source: row.consent_source || null, registered_at: row.created_at, onboarding: row.variant || null, ref: row.ref || null, lead_class: row.marketing ? 'Newsletter subscriber' : 'Registered player' }); }
      if (verified) await store.confirm(email); // they read our email: that's the confirmation
      store.event(isNew ? 'signup' : 'signin').catch(() => {});
      if (isNew && marketing) store.event('optin').catch(() => {});
      if (isNew && marketing && mail.enabled() && !verified) {
        const b = baseUrl(req);
        const m = confirmEmail({
          name, playUrl: b,
          confirmUrl: `${b}/confirm?e=${encodeURIComponent(email)}&t=${confirmToken(email)}`,
          unsubscribeUrl: `${b}/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}`,
        });
        mail.send({ to: email, ...m, unsubscribeUrl: `${b}/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}` })
          .catch(err => store.logError({ where: 'mail', message: err.message, stack: '', ua: '' }));
      }
      return res.json({ token: tokenFor(email), name, email, ...(isNew || verified ? { account: accountToken(email) } : {}) });
    }
  }

  app.get('/confirm', privatePage, async (req, res) => {
    const email = cleanEmail(req.query.e);
    if (!same(confirmToken(email), req.query.t || '')) return res.status(400).send(page('Link expired', '<h1>That link doesn’t look right</h1><p>Try the newest email from us.</p>'));
    await store.confirm(email);
    await store.setMarketing(email, true); // a click on our confirm link is the consent (also how a player turns emails back on)
    res.send(page('Confirmed', `<h1>✅ You're confirmed!</h1><p>We'll send Just Move It! and Starside Movers news to <b>${esc(email)}</b>.</p><p><a class="btn" href="/">Play now</a></p>`));
  });

  const unsub = async (req, res) => {
    const email = cleanEmail(req.query.e);
    if (!same(unsubToken(email), req.query.t || '')) return res.status(400).send(page('Link expired', '<h1>That link doesn’t look right</h1><p>Use the unsubscribe link from one of our emails.</p>'));
    await store.unsubscribe(email);
    store.event('unsubscribe').catch(() => {});
    res.send(page('Unsubscribed', `<h1>You're unsubscribed</h1><p><b>${esc(email)}</b> won't get any more Just Move It! emails. You can still play any time.</p><p><a class="btn" href="/">Back to the game</a></p>`));
  };
  app.get('/unsubscribe', privatePage, unsub);
  app.post('/unsubscribe', privatePage, unsub); // one-click unsubscribe from mail apps

  // settings: newsletter on/off for a signed-in player. Anyone can turn emails OFF for the address they played with;
  // turning them ON needs the account token, or else we email a confirm link to that address (double opt-in).
  app.post('/api/prefs', json, async (req, res) => {
    const { email, token, account } = creds(req);
    if (!verifyToken(email, token)) return res.status(401).json({ error: 'sign in first' });
    if (limited('prefs', req, 30, 3600_000)) return res.status(429).json({ error: 'Too many changes. Try again later.' });
    const on = req.body?.marketing === true;
    if (on && !verifyAccount(email, account)) {
      if (!mail.enabled()) return res.status(403).json({ error: 'Use the link in one of our emails to turn newsletters back on.' });
      const b = baseUrl(req);
      const m = confirmEmail({ name: '', playUrl: b, confirmUrl: `${b}/confirm?e=${encodeURIComponent(email)}&t=${confirmToken(email)}`, unsubscribeUrl: `${b}/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}` });
      mail.send({ to: email, ...m, unsubscribeUrl: `${b}/unsubscribe?e=${encodeURIComponent(email)}&t=${unsubToken(email)}` }).catch(err => store.logError({ where: 'mail', message: err.message, stack: '', ua: '' }));
      return res.status(202).json({ pending: true });
    }
    await store.setMarketing(email, on);
    store.event(on ? 'optin' : 'unsubscribe').catch(() => {});
    res.json({ ok: true, marketing: on });
  });
  app.get('/api/prefs', async (req, res) => {
    const { email, token, account } = creds(req);
    if (!verifyToken(email, token)) return res.status(401).json({ error: 'sign in first' });
    if (!verifyAccount(email, account)) return res.json({ marketing: null }); // whether someone gets our emails is theirs to know
    const row = (await store.listSignups()).find(r => r.email === email);
    res.json({ marketing: !!(row?.marketing && !row?.unsubscribed) });
  });

  // analytics + error reports: only from this site's own pages (Origin/Referer), each event counted a few times an hour per
  // visitor at most, and error reports capped and de-duplicated, so the dashboard numbers can't be inflated by a script
  const seenErrors = limiter(1, 3600_000);
  app.post('/api/event', json, (req, res) => {
    const name = String(req.body?.name || '');
    if (EVENTS.has(name) && sameOrigin(req) && !limited('event:' + name, req, name === 'visit' ? 3 : 10) && !limited('event', req, 120)) store.event(name).catch(() => {});
    res.status(204).end();
  });

  app.post('/api/error', json, (req, res) => {
    const key = String(req.body?.message || '').slice(0, 120);
    if (sameOrigin(req) && !limited('error', req, 20) && seenErrors.hit(key)) store.logError({ where: 'client', message: String(req.body?.message || '').slice(0, 500), stack: String(req.body?.stack || '').slice(0, 2000), ua: req.get('user-agent') }).catch(() => {});
    res.status(204).end();
  });

  app.get('/api/leaderboard', async (req, res) => {
    const day = isContractKey(req.query.day) ? req.query.day : new Date().toISOString().slice(0, 10);
    const rows = await store.topScores(day, 20);
    res.json({ day, rows: rows.map(r => ({ name: r.name, score: r.score, detail: r.detail })) }); // never expose emails
  });

  app.get('/api/profile', async (req, res) => {
    const { email, token } = creds(req);
    if (!verifyToken(email, token)) return res.status(401).json({ error: 'sign in first' });
    const p = await store.getProfile(email);
    res.json({ games: p.games, wins: p.wins, loaded: p.loaded, xp: p.xp || 0, ownedSuits: p.ownedSuits || [], credits: suitCredits(p) });
  });

  app.post('/api/shop/suit', express.json({ limit: '1kb' }), async (req, res) => {
    const { email, token, account } = creds(req);
    if (!verifyToken(email, token) || !verifyAccount(email, account)) return res.status(401).json({ error: 'Sign in to buy a suit.' });
    const suit = SHOP_SUITS.find(entry => entry.id === req.body?.id);
    if (!suit) return res.status(404).json({ error: 'Suit not found.' });
    const profile = await store.buySuit(email, suit);
    if (!profile) return res.status(409).json({ error: 'You need more crew credits.' });
    res.json({ credits: suitCredits(profile), ownedSuits: profile.ownedSuits });
  });

  // ---- business conversions: quote requests + confirmed bookings from the booking site ----
  const convKey = () => ((process.env.CONVERSION_KEY || '').length >= 16 ? process.env.CONVERSION_KEY : null); // never the admin key: the pixel puts it on a public page
  const TYPES = new Set(['quote', 'booking']);
  app.post('/api/conversion', json, async (req, res) => {
    const key = req.get('x-conversion-key') || req.query.key;
    const ip = clientIp(req);
    if (badKeys.blocked(ip)) return res.status(429).json({ error: 'too many bad keys' });
    if (!convKey() || !same(convKey(), String(key || ''))) { badKeys.hit(ip); return res.status(401).json({ error: 'bad key' }); }
    const type = String(req.body?.type || '');
    if (!TYPES.has(type)) return res.status(400).json({ error: 'type must be quote or booking' });
    await store.addConversion({ type, email: cleanEmail(req.body?.email), name: cleanName(req.body?.name), value: Math.max(0, Math.round(Number(req.body?.value) || 0)), source: 'webhook', note: String(req.body?.note || '').slice(0, 200) });
    res.json({ ok: true });
  });
  const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  app.get('/api/px', async (req, res) => { // <img src=".../api/px?t=booking&k=KEY&e=EMAIL&v=VALUE"> on a thank-you page
    if (convKey() && same(convKey(), String(req.query.k || '')) && TYPES.has(req.query.t) && !limited('px', req, 60)) {
      await store.addConversion({ type: req.query.t, email: cleanEmail(req.query.e), name: '', value: Math.max(0, Math.round(Number(req.query.v) || 0)), source: 'pixel', note: '' }).catch(() => {});
    }
    res.set('Cache-Control', 'no-store').type('image/gif').send(GIF);
  });

  // ---- admin (only when ADMIN_KEY is set, 16+ characters): log in once, then a signed HttpOnly cookie for 12 hours ----
  const secure = (req) => req.secure || isProd();
  /** a valid session, or (for scripts) the key in an x-admin-key header. Wrong keys count toward a lockout. */
  const admin = (req) => {
    if (adminSession(req)) return true;
    const k = req.get('x-admin-key');
    if (!k) return false;
    const ip = clientIp(req);
    if (badKeys.blocked(ip)) return false;
    if (adminKeyOk(k)) return true;
    badKeys.hit(ip); return false;
  };
  const loginPage = (msg = '') => page('Sign in', `<h1>Admin sign-in</h1>${msg ? `<p>${esc(msg)}</p>` : ''}
    <form method="post" action="/admin/login"><input type="password" name="key" placeholder="Admin key" autocomplete="current-password" required style="width:100%;padding:10px;border-radius:10px;border:0;margin-bottom:10px">
    <button class="btn" type="submit">Sign in</button></form>`);
  app.post('/admin/login', privatePage, express.urlencoded({ extended: false, limit: '1kb' }), (req, res) => {
    if (!adminEnabled()) return res.status(404).type('text').send('Not found');
    const ip = clientIp(req);
    if (badKeys.blocked(ip)) return res.status(429).send(loginPage('Too many wrong keys. Try again in 15 minutes.'));
    if (!sameOrigin(req) || !adminKeyOk(req.body?.key)) { badKeys.hit(ip); return res.status(401).send(loginPage('That key is not right.')); }
    badKeys.reset(ip);
    res.set('Set-Cookie', adminCookie(secure(req))).redirect(303, '/admin');
  });
  app.post('/admin/logout', privatePage, (req, res) => res.set('Set-Cookie', adminLogoutCookie(secure(req))).redirect(303, '/admin'));

  app.get('/api/signups.csv', privatePage, async (req, res) => {
    if (!admin(req)) return res.status(404).end();
    const rows = await store.listSignups();
    const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
    res.type('text/csv').attachment('starside-signups.csv').send([
      'name,email,marketing_ok,confirmed,unsubscribed,signed_up_at,last_seen,consent_at,consent_source,onboarding_version,referral',
      ...rows.map(r => [r.name, r.email, r.marketing && !r.unsubscribed ? 'yes' : 'no', r.confirmed === null ? 'n/a' : r.confirmed ? 'yes' : 'no', r.unsubscribed ? 'yes' : 'no', r.created_at, r.last_seen, r.consent_at, r.consent_source, r.variant, r.ref].map(q).join(',')),
    ].join('\n'));
  });

  app.post('/admin/conversion', privatePage, express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    if (!adminSession(req) || !sameOrigin(req)) return res.status(404).end(); // a signed-in admin, posting from this site
    const type = TYPES.has(req.body?.type) ? req.body.type : 'booking';
    await store.addConversion({ type, email: cleanEmail(req.body?.email), name: cleanName(req.body?.name) || 'Manual entry', value: Math.max(0, Math.round(Number(req.body?.value) || 0)), source: 'manual', note: String(req.body?.note || '').slice(0, 200) });
    res.redirect(303, '/admin#conversions');
  });

  app.get('/admin', privatePage, async (req, res) => {
    if (!adminEnabled()) return res.status(404).send(page('Not found', '<h1>Not found</h1>'));
    if (req.query.key !== undefined) { // old bookmark with ?key=…: sign in with it, then drop it from the address bar
      const ip = clientIp(req);
      if (!badKeys.blocked(ip) && adminKeyOk(req.query.key)) return res.set('Set-Cookie', adminCookie(secure(req))).redirect(303, '/admin');
      badKeys.hit(ip);
      return res.status(401).send(loginPage('That key is not right.'));
    }
    if (!adminSession(req)) return res.send(loginPage());
    const [signups, funnel, errors, conversions] = await Promise.all([store.listSignups(), store.funnel(30), store.recentErrors(20), store.listConversions(50)]);
    const total = (name) => funnel.filter(f => f.name === name).reduce((a, f) => a + f.n, 0);
    const steps = [['Visits', 'visit'], ['Sign-ups', 'signup'], ['Email opt-ins', 'optin'], ['Game starts', 'round_start'], ['Completed rounds', 'round_end'], ['Book-a-move clicks', ['book_click_home', 'book_click_results', 'book_click_gate']], ['Quote requests', 'quote'], ['Confirmed bookings', 'booking']]
      .map(([label, names]) => ({ label, n: [].concat(names).reduce((a, nm) => a + total(nm), 0) }));
    const revenue = conversions.filter(c => c.type === 'booking').reduce((a, c) => a + (c.value || 0), 0);
    const pct = (a, b) => (b ? Math.round((100 * a) / b) + '%' : '–');
    const marketing = signups.filter(s => s.marketing && !s.unsubscribed).length;
    const days = [...new Set(funnel.map(f => f.day))].sort().reverse();
    const cols = ['visit', 'signup', 'optin', 'round_start', 'round_end', 'book_click_home', 'book_click_results', 'quote', 'booking', 'tutorial_done', 'quickplay_click', 'share_click', 'feedback_up', 'feedback_down'];
    const n = (day, name) => funnel.find(f => f.day === day && f.name === name)?.n || 0;
    res.send(page('Just Move It! admin', `<h1>Just Move It! admin</h1>
      <p><b>${signups.length}</b> sign-ups · <b>${marketing}</b> OK to email · <b>${signups.filter(s => s.confirmed).length}</b> confirmed · <b>${signups.filter(s => s.unsubscribed).length}</b> unsubscribed</p>
      <form method="post" action="/admin/logout" style="float:right"><button class="btn" type="submit">Sign out</button></form>
      <p><a class="btn" href="/admin/rewards">Rewards, leads &amp; Ops/Wix sync</a> <a class="btn" href="/admin/errors">Error log</a> <a class="btn" href="/api/signups.csv">Download sign-ups (CSV)</a> · email confirmations: ${mailerEnabled() ? 'on' : 'off (set RESEND_API_KEY + MAIL_FROM)'} · storage: ${process.env.DATABASE_URL ? 'Postgres' : 'disk file'}</p>
      <h2>Is the game bringing in business? (last 30 days)</h2>
      <table><tr><th>Step</th><th class="n">Count</th><th class="n">From previous step</th></tr>
      ${steps.map((st, i) => `<tr><td>${st.label}</td><td class="n">${st.n}</td><td class="n">${i ? pct(st.n, steps[i - 1].n) : ''}</td></tr>`).join('')}
      <tr><td><b>Booking value logged</b></td><td class="n"><b>$${revenue.toLocaleString()}</b></td><td></td></tr></table>
      <h2 id="conversions">Quote requests &amp; bookings</h2>
      <form method="post" action="/admin/conversion" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:6px;margin-bottom:10px">
        <select name="type"><option value="booking">Booking</option><option value="quote">Quote request</option></select>
        <input name="name" placeholder="Customer name"><input name="email" placeholder="Email (optional)"><input name="value" placeholder="$ value" inputmode="numeric">
        <input name="note" placeholder="Note (e.g. mentioned the game)"><button class="btn" type="submit">Log it</button>
      </form>
      <table><tr><th>When</th><th>Type</th><th>Customer</th><th class="n">Value</th><th>Source</th><th>Played the game?</th></tr>
      ${conversions.map(c => `<tr><td>${esc(c.at).slice(0, 16)}</td><td>${esc(c.type)}</td><td>${esc(c.name || c.email)}</td><td class="n">${c.value ? '$' + c.value : ''}</td><td>${esc(c.source)}</td><td>${c.player ? 'yes' : '–'}</td></tr>`).join('') || '<tr><td colspan="6">None yet</td></tr>'}</table>
      <p style="font-size:13px">Automate it: POST <code>/api/conversion</code> with header <code>x-conversion-key</code> and JSON <code>{"type":"booking","email":"…","value":950}</code>, or put <code>&lt;img src="/api/px?t=booking&amp;k=KEY&amp;e=EMAIL&amp;v=VALUE"&gt;</code> on the booking confirmation page.</p>
      <h2>Daily funnel</h2><div style="overflow-x:auto"><table><tr><th>Day</th>${cols.map(c => `<th class="n">${c.replace('_', ' ')}</th>`).join('')}</tr>
      ${days.map(d => `<tr><td>${d}</td>${cols.map(c => `<td class="n">${n(d, c)}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="9">No traffic yet</td></tr>'}</table></div>
      <h2>Recent errors <a href="/admin/errors" style="font-size:14px">grouped, with stack traces →</a></h2><table><tr><th>When</th><th>Where</th><th>Message</th></tr>
      ${errors.map(e => `<tr><td>${esc(e.at).slice(0, 19)}</td><td>${esc(e.where)}</td><td>${esc(e.message)}</td></tr>`).join('') || '<tr><td colspan="3">None 🎉</td></tr>'}</table>`));
  });
}
