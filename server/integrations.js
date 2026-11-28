// Starside Ops / Wix: pluggable, off until configured. Every change worth syncing (a lead, a reward claim, a consent
// change) goes into an outbox; configured adapters receive it as a signed JSON webhook. Failures retry with backoff, so a
// slow or broken receiver never loses data and never slows the game. Nothing is queued while no adapter is set.
//
//   OPS_WEBHOOK_URL + OPS_WEBHOOK_SECRET   → Starside Ops
//   WIX_WEBHOOK_URL + WIX_WEBHOOK_SECRET   → a Wix Automations webhook (or any Wix-side endpoint)
//
// Receivers verify `x-jmi-signature` = hex HMAC-SHA256 of the raw body with their secret, and use `x-jmi-id` to ignore
// repeats (a retry resends the same id).
import crypto from 'node:crypto';

const MAX_TRIES = 12;
const backoff = (tries) => Math.min(6 * 3600_000, 30_000 * 2 ** Math.max(0, tries - 1)); // 30 s, 1 min, 2 min… up to 6 h

/** a webhook adapter: POSTs { id, type, at, data } with an HMAC signature */
export function webhookAdapter(name, url, secret) {
  return {
    name,
    async send(msg) {
      const body = JSON.stringify(msg);
      const sig = crypto.createHmac('sha256', secret).update(body).digest('hex');
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 10_000);
      try {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-jmi-signature': sig, 'x-jmi-id': msg.id, 'x-jmi-event': msg.type }, body, signal: ctl.signal });
        if (!r.ok) throw new Error(`${name} answered ${r.status}`);
      } finally { clearTimeout(t); }
    },
  };
}

/** the adapters this server is configured for (URL + a secret of 16+ characters each) */
export function adaptersFromEnv(env = process.env) {
  const out = [];
  for (const [name, u, k] of [['ops', 'OPS_WEBHOOK_URL', 'OPS_WEBHOOK_SECRET'], ['wix', 'WIX_WEBHOOK_URL', 'WIX_WEBHOOK_SECRET']]) {
    if (/^https:\/\//.test(env[u] || '') && (env[k] || '').length >= 16) out.push(webhookAdapter(name, env[u], env[k]));
  }
  return out;
}

export class Outbox {
  constructor(store, { adapters = adaptersFromEnv() } = {}) { this.store = store; this.adapters = adapters; this.busy = false; }
  get enabled() { return this.adapters.length > 0; }
  /** queue one change (does nothing while no adapter is configured) */
  async push(type, data) {
    if (!this.enabled) return null;
    const m = { id: crypto.randomUUID(), type, data, created_at: new Date().toISOString(), tries: 0, next_at: 0, sent_at: null, last_error: null };
    await this.store.addOutbox(m);
    await this.flush().catch(() => {}); // first try right away (callers don't wait on this)
    return m.id;
  }
  /** send whatever is due; every adapter must accept it for it to count as sent */
  async flush() {
    if (!this.enabled || this.busy) return;
    this.busy = true;
    try {
      const due = (await this.store.listOutbox()).filter(m => !m.sent_at && m.tries < MAX_TRIES && (m.next_at || 0) <= Date.now());
      for (const m of due) {
        try {
          for (const a of this.adapters) await a.send({ id: m.id, type: m.type, at: m.created_at, data: m.data });
          await this.store.updateOutbox(m.id, { sent_at: new Date().toISOString(), last_error: null });
        } catch (err) {
          const tries = (m.tries || 0) + 1;
          await this.store.updateOutbox(m.id, { tries, last_error: String(err?.message || err).slice(0, 200), next_at: Date.now() + backoff(tries) });
        }
      }
    } finally { this.busy = false; }
  }
  /** retry on a timer (unref'd: never keeps the process alive) */
  start(everyMs = 30_000) { if (this.enabled && !this.timer) { this.timer = setInterval(() => this.flush().catch(() => {}), everyMs); this.timer.unref?.(); } return this; }
}
