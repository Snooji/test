// Real-world employee benefits (Starside discounts earned by finishing jobs), the optional "next move" form, lead
// classes, and the admin page that controls the campaign. Offers are set by an admin, never hard-coded beyond the
// default below (the 15%-off, mention-the-game offer already approved and live).
import crypto from 'node:crypto';
import { verifyToken, verifyAccount, cleanEmail } from './signups.js';
import { privatePage, adminSession, sameOrigin, adminEnabled } from './security.js';

export const DEFAULT_CAMPAIGN = {
  id: 'mention-15', active: true, title: 'Real-world employee benefit', pct: 15,
  offer: '15% off Starside moving services', area: 'Central Florida service area',
  terms: 'Mention Just Move It! or give your code when you book. Can\'t be combined with other offers.',
  expiresDays: 90, minRounds: 1,
  bookUrl: 'https://www.starsidemovers.com/book-online?utm_source=justmoveit&utm_medium=game&utm_campaign=just-move-it&utm_content=reward',
};
export async function campaign(store) { return { ...DEFAULT_CAMPAIGN, ...((await store.getSetting('campaign')) || {}) }; }

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I: codes get read out over the phone
const chunk = () => Array.from(crypto.randomBytes(4), b => ALPHA[b % ALPHA.length]).join('');

/** a signed-in mover finished a qualifying job: one reward per campaign, with its own code and expiry (null if none) */
export async function earnReward(store, email, camp = null) {
  email = cleanEmail(email);
  if (!email) return null;
  const c = camp || await campaign(store);
  if (!c.active) return null;
  if (await store.findReward({ email, campaign_id: c.id })) return null;
  let code; for (let i = 0; i < 5 && (!code || await store.findReward({ code })); i++) code = `JMI-${chunk()}-${chunk()}`;
  const now = Date.now();
  const r = { id: crypto.randomUUID(), email, campaign_id: c.id, code, pct: c.pct, title: c.title, offer: c.offer, area: c.area, terms: c.terms,
    issued_at: new Date(now).toISOString(), expires_at: new Date(now + (c.expiresDays || 90) * 864e5).toISOString(), claimed_at: null, redeemed_at: null };
  await store.addReward(r);
  store.event('reward_earned').catch(() => {});
  return r;
}

const TIMEFRAMES = new Set(['30d', '90d', 'year', 'unsure', 'playing']);
const SERVICES = new Set(['loading', 'unloading', 'both', 'assembly', 'handyman', 'junk', 'other']);
const CONTACTS = new Set(['email', 'phone', 'text']);

/** what someone actually is to the business, from what they did (registering alone is not a sales lead) */
export function classifyLead({ signup = {}, games = 0, claimed = 0, lead = null, conversions = [] } = {}) {
  if (conversions.some(c => c.type === 'booking')) return 'Booked customer';
  if (conversions.some(c => c.type === 'quote')) return 'Estimate requested';
  if (lead && ['30d', '90d'].includes(lead.timeframe) && lead.zip) return 'Qualified moving lead';
  if (lead && lead.timeframe && lead.timeframe !== 'playing') return 'Potential moving customer';
  if (claimed > 0) return 'Reward claimant';
  if (games >= 3) return 'Active player';
  if (signup.marketing && !signup.unsubscribed) return 'Newsletter subscriber';
  return 'Registered player';
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const publicReward = (r) => ({ id: r.id, title: r.title, offer: r.offer, pct: r.pct, area: r.area, terms: r.terms, issued_at: r.issued_at, expires_at: r.expires_at,
  claimed: !!r.claimed_at, expired: Date.parse(r.expires_at) < Date.now(), ...(r.claimed_at ? { code: r.code } : {}) });

export function rewardRoutes(app, express, store, outbox) {
  const json = express.json({ limit: '4kb' });
  /** a signed-in mover on a device that proved the email (rewards are worth money: the play token alone isn't enough) */
  const who = (req) => {
    const email = cleanEmail(req.get('x-sm-email')), token = String(req.get('x-sm-token') || ''), account = String(req.get('x-sm-account') || '');
    return verifyToken(email, token) && verifyAccount(email, account) ? email : null;
  };
  const snapshotFor = async (email) => {
    const [signup] = (await store.listSignups()).filter(s => s.email === email);
    const prof = await store.getProfile(email), rewards = await store.listRewards(email), lead = await store.getLead(email);
    const conversions = (await store.listConversions(500)).filter(c => c.email === email);
    return { signup: signup || {}, games: prof.games, claimed: rewards.filter(r => r.claimed_at).length, lead, conversions };
  };
  const sync = async (type, email, extra = {}) => {
    if (!outbox?.enabled) return;
    const s = await snapshotFor(email);
    // only what Ops needs: contact, consent, intent and reward status (gaming stats stay here)
    outbox.push(type, { email, name: s.signup.name || null, newsletter: !!(s.signup.marketing && !s.signup.unsubscribed), consent_at: s.signup.consent_at || null,
      verified: !!s.signup.confirmed, registered_at: s.signup.created_at || null, matches: s.games, rewards_claimed: s.claimed, lead_class: classifyLead(s),
      timeframe: s.lead?.timeframe || null, move_date: s.lead?.date || null, zip: s.lead?.zip || null, services: s.lead?.services || [], contact: s.lead?.contact || null,
      phone: s.lead?.contact && s.lead.contact !== 'email' ? s.lead?.phone || null : null, ...extra }).catch(() => {});
  };

  app.get('/api/rewards', async (req, res) => {
    const email = who(req); if (!email) return res.json({ rewards: [], signedIn: false });
    res.json({ signedIn: true, rewards: (await store.listRewards(email)).map(publicReward), campaign: await campaign(store).then(c => (c.active ? { offer: c.offer, area: c.area, minRounds: c.minRounds } : null)) });
  });
  app.post('/api/rewards/claim', json, async (req, res) => {
    const email = who(req); if (!email) return res.status(401).json({ error: 'Clock in first.' });
    const r = await store.findReward({ id: String(req.body?.id || ''), email });
    if (!r) return res.status(404).json({ error: 'No such reward.' });
    if (Date.parse(r.expires_at) < Date.now()) return res.status(410).json({ error: 'That reward has expired.' });
    if (!r.claimed_at) { await store.updateReward(r.id, { claimed_at: new Date().toISOString() }); store.event('reward_claimed').catch(() => {}); sync('reward_claimed', email, { reward_code: r.code, reward_offer: r.offer }); }
    const c = await campaign(store);
    res.json({ code: r.code, offer: r.offer, terms: r.terms, area: r.area, expires_at: r.expires_at, bookUrl: `${c.bookUrl}&promo=${encodeURIComponent(r.code)}` });
  });
  // "When are you planning your next move?" — optional; one record per email; validated here, never trusted from the page
  app.post('/api/interest', json, async (req, res) => {
    const email = who(req); if (!email) return res.status(401).json({ error: 'Clock in first.' });
    const b = req.body || {};
    if (!TIMEFRAMES.has(b.timeframe)) return res.status(400).json({ error: 'Pick when you plan to move.' });
    const data = { timeframe: b.timeframe };
    if (b.timeframe !== 'playing') {
      data.date = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : null;
      data.zip = /^\d{5}$/.test(String(b.zip || '')) ? String(b.zip) : null;
      data.services = (Array.isArray(b.services) ? b.services : []).filter(x => SERVICES.has(x)).slice(0, 7);
      data.contact = CONTACTS.has(b.contact) ? b.contact : null;
      const digits = String(b.phone || '').replace(/\D/g, '');
      data.phone = data.contact && data.contact !== 'email' && digits.length >= 7 && digits.length <= 15 ? digits : null;
    }
    await store.upsertLead(email, data);
    store.event(b.timeframe === 'playing' ? 'just_playing' : 'moving_interest_submitted').catch(() => {});
    sync('lead', email);
    res.json({ ok: true });
  });

  // ---- admin: the campaign (no deploy needed for routine changes), rewards, leads by class, the sync outbox ----
  app.post('/admin/campaign', privatePage, express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    if (!adminSession(req) || !sameOrigin(req)) return res.status(404).end();
    const b = req.body || {}, cur = await campaign(store);
    const pct = Math.max(0, Math.min(50, Math.round(Number(b.pct) || 0)));
    const next = { ...cur, active: b.active === 'on', pct, offer: String(b.offer || cur.offer).slice(0, 120), area: String(b.area || cur.area).slice(0, 120),
      terms: String(b.terms || cur.terms).slice(0, 400), expiresDays: Math.max(1, Math.min(730, Math.round(Number(b.expiresDays) || cur.expiresDays))),
      minRounds: Math.max(1, Math.min(50, Math.round(Number(b.minRounds) || 1))) };
    if (b.newId === 'on') next.id = 'c-' + Date.now().toString(36); // a new campaign: everyone can earn this one once more
    await store.setSetting('campaign', next);
    res.redirect(303, '/admin/rewards');
  });
  app.get('/admin/rewards', privatePage, async (req, res) => {
    if (!adminEnabled() || !adminSession(req)) return res.redirect(303, '/admin');
    const c = await campaign(store), rewards = await store.listRewards(), leads = await store.listLeads(), signups = await store.listSignups();
    const conversions = await store.listConversions(1000), outboxRows = outbox?.enabled ? await store.listOutbox() : [];
    const classes = {};
    for (const s of signups) {
      const rw = rewards.filter(r => r.email === s.email), prof = await store.getProfile(s.email);
      const k = classifyLead({ signup: s, games: prof.games, claimed: rw.filter(r => r.claimed_at).length, lead: leads.find(l => l.email === s.email), conversions: conversions.filter(x => x.email === s.email) });
      classes[k] = (classes[k] || 0) + 1;
    }
    const order = ['Booked customer', 'Estimate requested', 'Qualified moving lead', 'Potential moving customer', 'Reward claimant', 'Active player', 'Newsletter subscriber', 'Registered player'];
    const byVariant = ['A', 'B'].map(v => { const ss = signups.filter(s => s.variant === v); return { v, n: ss.length, booked: ss.filter(s => conversions.some(x => x.email === s.email && x.type === 'booking')).length, leads: ss.filter(s => { const l = leads.find(x => x.email === s.email); return l && ['30d', '90d'].includes(l.timeframe); }).length }; });
    res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Just Move It! rewards &amp; leads</title>
<style>body{margin:0;font-family:system-ui,sans-serif;background:#252826;color:#f5f0e3;padding:16px}main{max-width:900px;margin:auto}a{color:#e8bd45}
table{border-collapse:collapse;width:100%;font-size:14px;margin-bottom:18px}td,th{border-bottom:1px solid #4a4b47;padding:6px;text-align:left}.n{text-align:right}
form.c{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;background:#f5f0e3;color:#252826;padding:12px;border-radius:4px}
form.c label{display:grid;gap:3px;font-size:13px;font-weight:600}input,textarea{font:inherit;padding:6px}button{background:#252826;color:#f5f0e3;border:0;padding:10px 14px;font-weight:700;border-radius:4px}</style></head><body><main>
<p><a href="/admin">← Admin</a></p><h1>Rewards, leads &amp; sync</h1>
<h2>Campaign</h2><form class="c" method="post" action="/admin/campaign">
<label><span><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Active</span></label>
<label>Discount % (0–50)<input name="pct" value="${esc(c.pct)}" inputmode="numeric"></label>
<label>Offer line<input name="offer" value="${esc(c.offer)}"></label>
<label>Service area<input name="area" value="${esc(c.area)}"></label>
<label>Expires after (days)<input name="expiresDays" value="${esc(c.expiresDays)}" inputmode="numeric"></label>
<label>Jobs to complete first<input name="minRounds" value="${esc(c.minRounds)}" inputmode="numeric"></label>
<label style="grid-column:1/-1">Terms (stacking, qualifying services)<textarea name="terms" rows="2">${esc(c.terms)}</textarea></label>
<label><span><input type="checkbox" name="newId"> Start as a new campaign (players can earn it again)</span></label>
<button type="submit">Save campaign</button></form>
<p>Campaign id <code>${esc(c.id)}</code> · ${rewards.length} rewards issued · ${rewards.filter(r => r.claimed_at).length} claimed · ${rewards.filter(r => r.redeemed_at).length} redeemed</p>
<h2>Contacts by what they did</h2><table><tr><th>Class</th><th class="n">People</th></tr>${order.map(k => `<tr><td>${k}</td><td class="n">${classes[k] || 0}</td></tr>`).join('')}</table>
<h2>Onboarding versions</h2><table><tr><th>Version</th><th class="n">Registered</th><th class="n">Moving in 90 days</th><th class="n">Booked</th></tr>${byVariant.map(r => `<tr><td>${r.v === 'A' ? 'A · hire form first' : 'B · one match first'}</td><td class="n">${r.n}</td><td class="n">${r.leads}</td><td class="n">${r.booked}</td></tr>`).join('')}</table>
<h2>Moving plans (latest)</h2><table><tr><th>Email</th><th>When</th><th>ZIP</th><th>Services</th><th>Contact</th><th>Updated</th></tr>
${leads.sort((a, b) => String(b.updated_at).localeCompare(a.updated_at)).slice(0, 100).map(l => `<tr><td>${esc(l.email)}</td><td>${esc(l.timeframe)}</td><td>${esc(l.zip || '')}</td><td>${esc((l.services || []).join(', '))}</td><td>${esc(l.contact || '')}${l.phone ? ' ' + esc(l.phone) : ''}</td><td>${esc(String(l.updated_at).slice(0, 16))}</td></tr>`).join('') || '<tr><td colspan="6">None yet</td></tr>'}</table>
<h2>Starside Ops / Wix sync</h2><p>${outbox?.enabled ? `On: ${outbox.adapters.map(a => a.name).join(', ')}. ${outboxRows.filter(m => !m.sent_at).length} waiting, ${outboxRows.filter(m => m.sent_at).length} sent.` : 'Off. Set OPS_WEBHOOK_URL + OPS_WEBHOOK_SECRET (and/or WIX_WEBHOOK_URL + WIX_WEBHOOK_SECRET) on the server to switch it on. Nothing is queued until then.'}</p>
${outboxRows.filter(m => !m.sent_at && m.last_error).slice(0, 20).map(m => `<p>⚠️ ${esc(m.type)} for ${esc(m.data?.email)}: ${esc(m.last_error)} (try ${m.tries})</p>`).join('')}
</main></body></html>`);
  });
}

/** after a round: qualifying signed-in movers earn the campaign's reward (returns the new rewards) */
export async function rewardsAfterRound(store, players) {
  const c = await campaign(store), out = [];
  if (!c.active) return out;
  for (const p of players) {
    if (!p.email) continue;
    const prof = await store.getProfile(p.email);
    if ((prof.games || 0) < (c.minRounds || 1)) continue;
    const r = await earnReward(store, p.email, c);
    if (r) out.push({ id: p.id, reward: r });
  }
  return out;
}
