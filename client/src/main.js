import { PARTS, REGIONS, SWATCHES, defaultLoadout, encodeLoadout, partUnlocked, partLockText } from '../../shared/custom.js';
import { initStarsideMenu, setSheet as smSetSheet, render as smRender } from './starside-menu.js';
import { mountLockerPreview, unmountLockerPreview } from './locker-preview.js';
import jobAtlas from './job-atlas.json';
// fonts are self-hosted; ask for the ones canvas labels use so they are ready before the first sprite is drawn
try { for (const f of ["700 24px \"Barlow Semi Condensed\"", "400 24px Bungee", "600 24px \"IBM Plex Mono\""]) document.fonts?.load(f); } catch {}
// crash-loop breaker: if the last load never got to run for 8 s (iOS kills the page when it runs out of graphics memory),
// start in safe mode from now on (lower resolution, no shadows, no yard decorations). ?safe=0 turns it back off, ?safe=1 forces it.
try {
  const q = new URLSearchParams(location.search).get('safe');
  if (q === '0') { localStorage.removeItem('sm_safe'); localStorage.removeItem('sm_boot'); }
  else if (q === '1' || localStorage.getItem('sm_boot') === '1') localStorage.setItem('sm_safe', '1');
  localStorage.setItem('sm_boot', '1'); setTimeout(() => { try { localStorage.removeItem('sm_boot'); } catch {} }, 8000);
} catch {}
import './migrate.js'; // (first: brings progress over from the old address before anything reads it)
import { Client } from '@colyseus/sdk';
import { publicOrigin, isOldHost, NEW_HOST, collectPrefs, moveHash } from './domain.js';
import { GameScene, TEAM_COLORS } from './scene.js';
const TEAM_NAMES = ['Orange', 'Teal', 'Purple'];
const teamChip = (t) => t ? `<span class="tchip" style="--tc:${TEAM_COLORS[t - 1]}">${teamMark(t)}${TEAM_NAMES[t - 1]}</span>` : '';
import { Input, ACTIONS, keyName, PAD_LABEL } from './input.js';
import { mergeItems } from '../../shared/snap.js';
import { PORTRAITS, CHARACTERS, portrait, charInfo, CREW_ORDER, setPortrait } from './portraits.js';
import { makeMover, renderClassicPortraits } from './voxel.js';
import { itemIcon, itemIconKey, onItemIcon } from './item-icon.js';
import { charUnlocked, unlockText, unlockProgress } from '../../shared/roster.js';
import { needsTwo, ITEM_TYPES, TIPS, RULES, canRevive, QUICK_CHAT_PRESETS, REPORT_REASONS, footprint, orientations, ORIENT_LABEL, SUITS, SHOP_SUITS, suitUnlocked, weekKey, rankedKey, TWIST_LABEL, handTruckPiece, flatTurns, DOLLY_BOXES } from '../../shared/logic.js';
import { inRamp } from '../../shared/world.js';
import { SAB } from '../../shared/sabotage.js';
import { FLOOR_DZ } from '../../shared/level.js';
import { rankFor } from '../../shared/ranks.js';
import { inviteLink, roomFromInput, rematchText } from '../../shared/share.js';
import { shareCard } from './card.js';
import { sfx, setMuted, isMuted, setMusic, isMusicOn, musicMood, musicDuck, setVolume, getVolumes } from './audio.js';
import { Feel, mixFor } from './feel.js';
import { drawMinimap } from './minimap.js';
import { RoundReplay } from './replay.js';
import { PadNav, activePad, sample, isSony, PAD_ACTIONS, padName, pressedAssignable, currentPadMap } from './gamepad.js';
import { setColourAssist, setTextSize, normCb, normText, reducedMotion, teamMark, assistOn } from './a11y.js';
import { Couch, PadSlot, listPads, padLabel, padButtonName, paneLayout, MAX_LOCAL } from './couch.js';
import { initTestLog, setTestLogMode, logInput, flushTestLog } from './testlog.js';
import { initBuilder, openBuilder, customOpts, customBadge, customName, readCustomLoadout, saveCustomLoadout } from './builder.js';
import { moverPicker, keepFocus, view as pickView } from './moverpick.js'; // custom mover (Locker editor)
import { openSimLab, botLevel } from './sim-lab.js';
import { ageCheck } from './age-check.js';
import { t, tr, initLang, setLang, getLang, onLang, applyDom } from './i18n.js';
import { saveRejoin, clearRejoin, pendingRejoin, tokenFor, rejoinError, HEARTBEAT_MS } from './rejoin.js';
{ // the voxel crew's rendered portraits for the four classic movers
  document.body.classList.add('voxel');
  try { for (const [id, url] of Object.entries(renderClassicPortraits())) setPortrait(id, url); } catch (e) { console.warn('portraits', e); }
}

const $ = (id) => document.getElementById(id);
initLang(); // the saved language (or Spanish on a Spanish browser) before anything is drawn
/** write only when it changes: no layout work when a snapshot repeats what's on screen (20 times a second) */
const setText = (id, v) => { const e = typeof id === 'string' ? $(id) : id; v = tr(v); if (e.textContent !== v) e.textContent = v; };
const setHTML = (id, v) => { const e = typeof id === 'string' ? $(id) : id; if (e.dataset.html !== v) { e.dataset.html = v; e.innerHTML = v; } };
const show = (el, on = true) => (typeof el === 'string' ? $(el) : el).classList.toggle('hidden', !on);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isTouch = matchMedia('(pointer: coarse)').matches;

const wsUrl = location.port === '5173' ? `ws://${location.hostname}:2567` : `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
const httpBase = location.port === '5173' ? `http://${location.hostname}:2567` : '';
const client = new Client(wsUrl);

let gate = null;
try { gate = JSON.parse(localStorage.getItem('sm_gate') || 'null'); } catch { gate = null; }
let testMode = false, pendingCouchOpts = null, ratingTimer = null;
let room = null, snap = null, myId = null, lastPhase = null, myVote = null;
let prefChar = null, prefDiff = 'normal', prefSuit = 'classic';
try { prefChar = localStorage.getItem('sm_char'); prefDiff = localStorage.getItem('sm_diff') || 'normal'; prefSuit = localStorage.getItem('sm_suit') || 'classic'; } catch {}
let guest = null, rewardJustEarned = null, kickedNote = null;
let social = { code: '', friends: [], incoming: [], outgoing: [], invites: [] }; // friends + invites (names and codes only: never emails) // onboarding version B: a guest pass for one introductory round
let reconnecting = false;
// rejoin after a refresh or a killed tab (client/src/rejoin.js): the token lives in localStorage; this tab's id tells
// a reloaded tab (same id) from another tab that must not grab a crew this one is still playing in
const LS = (() => { try { return localStorage; } catch { return null; } })();
const tabId = (() => { try { let t = sessionStorage.getItem('sm_tab'); if (!t) { t = Math.random().toString(36).slice(2, 10); sessionStorage.setItem('sm_tab', t); } return t; } catch { return null; } })();
const LIVE_PHASES = ['countdown', 'playing', 'meeting', 'driveoff']; // while the server holds a dropped mover's spot
let myRole = null; // sabotage: true = saboteur, false = crew; told privately by the server
let myRoleName = null, myPartners = [], myJobs = [], meetingInfo = null, myHold = null, myMeet = null; // pack the house: my role, my partner(s), my job list, the last meeting's evidence
let myProfile = { games: 0, wins: 0, loaded: 0, xp: 0 }, myStreak = { streak: 0, best: 0, today: false };
const todayUTC = () => new Date().toISOString().slice(0, 10);

// ---- funnel + error reporting (anonymous counters; no personal data) ----
/** who you are, sent in headers (never in the URL, which lands in server logs) */
/** anonymous per-device id for the funnel (random; never an email or a name) and the invite that brought this device */
const sid = (() => { try { let v = localStorage.getItem('sm_sid'); if (!v) { v = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => (b % 36).toString(36)).join(''); localStorage.setItem('sm_sid', v); } return v; } catch { return null; } })();
try { const r = new URLSearchParams(location.search).get('ref'); if (r && !localStorage.getItem('sm_ref')) localStorage.setItem('sm_ref', r.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)); } catch {}
/** this device's short anonymous referral tag (first 10 characters of its funnel id) */
const refTag = (sid || '').slice(0, 10);
const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
/** onboarding version: A = hire form before the first match, B = one guest match first (server setting, A/B per device) */
let variant = stored('sm_variant') || 'A';
const authHeaders = () => (gate ? { 'x-sm-email': gate.email, 'x-sm-token': gate.token, ...(gate.account ? { 'x-sm-account': gate.account } : {}) } : {});
const track = (name) => { try { navigator.sendBeacon?.(httpBase + '/api/event', new Blob([JSON.stringify({ name })], { type: 'application/json' })) || fetch(httpBase + '/api/event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }), keepalive: true }); } catch {} };
let errorsSent = 0;
const reportError = (message, stack) => {
  if (errorsSent++ >= 5) return;
  fetch(httpBase + '/api/error', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: String(message).slice(0, 500), stack: String(stack || '').slice(0, 2000) }), keepalive: true }).catch(() => {});
};
addEventListener('error', (e) => reportError(e.message, e.error?.stack));
addEventListener('unhandledrejection', (e) => reportError(e.reason?.message || e.reason, e.reason?.stack));
track('visit');

const scene = new GameScene($('app'));
const input = new Input({
  onCallout: () => room?.send('callout'), onSab: () => room?.send('sab'), onChatKey: () => focusChat(), onHelp: () => room?.send('help'),
  onMenu: () => padMenu(),
  onLog: (kind, key, v) => { if (testMode) logInput(1, kind, key, v); },
  onPad: (on) => { renderKeyHelp(); toast(on ? '🎮 Controller connected: left stick moves, A grab/drop (hold to wrap), B dash, X rotate, RB flip, Y help, LB call out, Start menu. In menus: d-pad or stick to move, A to select, B to go back.' : '🎮 Controller disconnected.'); },
});

// ---------- gate ----------
// emails this device has already proved (so signing back in doesn't need a new code)
const knownAccounts = () => { try { return JSON.parse(localStorage.getItem('sm_accts') || '{}'); } catch { return {}; } };
const rememberAccount = (email, account) => { if (!account) return; const a = knownAccounts(); a[email.toLowerCase()] = account; try { localStorage.setItem('sm_accts', JSON.stringify(a)); } catch {} };
let codeFor = null; // the email a code was sent to
const codeStep = (email) => {
  codeFor = email;
  show('gate-code-row', !!email);
  $('gate-name').disabled = $('gate-email').disabled = !!email;
  $('gate-submit').textContent = email ? t('gate.check', 'Check code & clock in') : t('clock_in', 'Clock in');
  if (email) { $('gate-code-note').innerHTML = `We emailed a 6-digit code to <b>${esc(email)}</b>. Check spam too.`; $('gate-code').value = ''; $('gate-code').focus(); }
};
const signedIn = (j) => {
  rememberAccount(j.email, j.account); gate = j; guest = null;
  try { localStorage.setItem('sm_gate', JSON.stringify(j)); } catch {}
  track('registration_completed'); if ($('gate-news').checked) track('newsletter_opted_in'); if (stored('sm_ref')) track('referral_joined');
  const next = pendingAction; pendingAction = null; // (closing the hire form forgets it, so take it first)
  codeStep(null); sfx('stamp'); closeSheet(); route();
  if (next) next();
};
async function askCode() {
  const name = $('gate-name').value.trim(), email = $('gate-email').value.trim();
  if (!name) { $('gate-err').textContent = tr('Pick a mover name first (up to 16 letters).'); $('gate-name').focus(); return; }
  if (!email) { $('gate-err').textContent = tr('Enter your email. We send you a code to sign in.'); $('gate-email').focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { $('gate-err').textContent = tr('That email doesn’t look right. Check for typos.'); $('gate-email').focus(); return; }
  const r = await fetch(httpBase + '/api/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, email, account: knownAccounts()[email.toLowerCase()], marketing: $('gate-news').checked, variant, sid, ref: stored('sm_ref') || undefined }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Could not sign you in. Try again in a minute.');
  if (j.verify) codeStep(j.email); else signedIn(j);
}
$('gate-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('gate-err').textContent = '';
  const btn = $('gate-submit'); btn.disabled = true;
  try {
    if (!codeFor) await askCode();
    else {
      const code = $('gate-code').value.replace(/\D/g, '');
      if (code.length !== 6) { $('gate-err').textContent = tr('Type the 6-digit code from the email.'); return; }
      const r = await fetch(httpBase + '/api/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: codeFor, code }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That code didn’t work.');
      signedIn(j);
    }
  } catch (err) { $('gate-err').textContent = /fetch|network/i.test(err.message) ? 'Can’t reach the game right now. Check your signal and try again.' : err.message; }
  finally { btn.disabled = false; }
});
$('gate-resend').addEventListener('click', async () => { $('gate-err').textContent = ''; codeStep(null); try { await askCode(); toast('📧 New code sent'); } catch (err) { $('gate-err').textContent = err.message; } });
$('gate-back').addEventListener('click', () => { $('gate-err').textContent = ''; codeStep(null); });
$('btn-signout').onclick = () => { try { localStorage.removeItem('sm_gate'); } catch {} gate = null; closeSheet(); route(); openSheet('hire'); };

// ---------- home ----------
const roomFromUrl = () => new URLSearchParams(location.search).get('room');
const parseCode = roomFromInput;
/** anything that plays: signed in → go; a guest round still available (version B) → go as a guest; else the hire form first */
let pendingAction = null;
async function play(action) {
  await configReady;
  if (testMode || gate?.token) return action();
  if (stored('sm_age') === 'child') { pendingAction = action; return playAsChild(); }
  if (variant === 'B' && stored('sm_guest_used') !== '1') {
    try {
      const r = await fetch(httpBase + '/api/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (r.ok) { guest = await r.json(); return action(); }
    } catch {}
  }
  pendingAction = action; openSheet('hire'); track('registration_started');
}
/** under 13: a guest pass, so nothing about them is collected or stored */
async function playAsChild() {
  const action = pendingAction || (() => quickPlay()); pendingAction = null;
  if (!guest?.child) {
    const r = await fetch(httpBase + '/api/guest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"child":true}' }).catch(() => null);
    if (!r?.ok) return toast(t('age.offline', 'Couldn’t connect. Try again.'));
    guest = { ...await r.json(), child: true };
  }
  action();
}
/** the test build's couch: straight to the lobby, where more controllers press a button to join (Sabotage is one screen each: solo) */
function openCouch(opts = {}) {
  if (opts.game === 'sabotage') return connect(null, opts);
  startCouch(opts);
}
// Quick Play: the standard move, or any job-board mode (each mode matches only with its own kind)
const quickPlay = (opts = {}) => { track('quickplay_click'); track('matchmaking_started'); connect(null, { difficulty: prefDiff, ...opts, quick: opts.quick || opts.game || opts.mode || true }); };
$('btn-quick').onclick = () => play(() => (testMode ? openCouch({ difficulty: prefDiff, mode: '3min' }) : quickPlay()));
$('coach-skip').onclick = () => { track('tutorial_skipped'); room?.send('skipTutorial'); };
$('btn-create').onclick = () => play(() => { track('create_click'); track('crew_created'); connect(null); });
const startTraining = () => { track('tutorial_start'); track('training_started'); connect(null, { tutorial: true }); };
$('btn-train').onclick = () => play(startTraining);
$('btn-clockin').onclick = () => (gate?.token ? openSheet('settings') : openSheet('hire'));

// ---------- the contract board (Select a Job): only modes the game really plays ----------
const DIFF_NAME = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
const diffName = (d) => t(DIFF_NAME[d] ? d : 'normal', DIFF_NAME[d] || 'Normal');
const CONTRACTS = () => [
  { id: 'standard', name: 'Standard Move', tag: 'Competitive', rule: 'Load more of the house than your crewmates in 3 minutes. Heavy low, fragile high, nothing crushed.', level: 2, opts: { mode: '3min' }, how: ['solo', 'public', 'private'] },
  { id: 'full', name: 'Full Load', tag: 'Everything goes', rule: 'The whole house goes in the truck, no clock. Pack it tight and safe.', level: 3, opts: { mode: 'load' }, how: ['solo', 'public', 'private'] },
  { id: 'sabotage', name: 'Sabotage', tag: '4–6 movers', rule: 'Pack the house as a crew while a saboteur wrecks it. Catch them before the truck leaves.', level: 3, opts: { game: 'sabotage', crew: 6 }, how: ['solo', 'public', 'private'] },
  { id: 'daily', name: 'Daily Contract', tag: todayUTC(), rule: 'Today\'s house, the same for every mover. Post a score on the daily board.', level: 2, opts: { daily: todayUTC(), difficulty: 'normal' }, how: ['solo'] },
  { id: 'weekly', name: 'Weekly Contract', tag: weekKey(), rule: 'This week\'s big two-floor house, the same for every mover. Worth double the XP. Post a score on the weekly board.', level: 3, opts: { daily: weekKey(), difficulty: 'normal' }, how: ['solo'] },
  { id: 'season', name: 'Seasonal Ranked', tag: rankedKey('season').slice(7), rule: 'A fixed two-floor house for the month. Compete for the highest score on Hard.', level: 3, opts: { daily: rankedKey('season') }, how: ['solo'] },
  { id: 'tournament', name: 'Weekly Tournament', tag: weekKey(), rule: 'A fixed three-floor house each week. Take on Hard AI and post your best score.', level: 3, opts: { daily: rankedKey('tournament') }, how: ['solo'] },
  { id: 'custom', name: 'Custom Contract', tag: 'Your rules', rule: 'A private crew with every setting: mode, house code, floors, twists, teams, AI.', level: 1, opts: {}, how: ['private'] },
];
const jobText = (c, f) => t(`job.${c.id}.${f}`, c[f]);
const jobSelection = { tab: 'full', mode: 'solo', access: 'public', contract: 'daily' };
const jobLabels = {
  full: 'Full Load', sabotage: 'Sabotage', contracts: 'Contracts',
  solo: 'Solo vs AI', unranked: 'Unranked', ranked: 'Ranked',
  public: 'Public', private: 'Private',
  daily: 'Daily', weekly: 'Weekly', tournament: 'Weekly Tournament',
  start: 'Start Move', launch: 'Launch Contract',
};
const jobAtlasUrl = '/jmi-components/job/atlas.webp';
const jobAtlasImage = new Image();
jobAtlasImage.src = jobAtlasUrl;
jobAtlasImage.decode().then(() => document.documentElement.classList.add('job-atlas-ready')).catch(() => {});
function jobSprite(key) {
  const [x, y, width, height] = jobAtlas.slots[key];
  return `<svg class="job-sprite" viewBox="0 0 ${width} ${height}" aria-hidden="true" focusable="false"><svg width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}" overflow="hidden"><image href="${jobAtlasUrl}" width="${jobAtlas.width}" height="${jobAtlas.height}"/></svg></svg>`;
}
function updateJobButton(button, next) {
  button.setAttribute('aria-pressed', next.getAttribute('aria-pressed'));
  const [frame, crop] = button.querySelectorAll('svg');
  const [nextFrame, nextCrop] = next.querySelectorAll('svg');
  frame.setAttribute('viewBox', nextFrame.getAttribute('viewBox'));
  for (const attribute of ['width', 'height', 'viewBox']) crop.setAttribute(attribute, nextCrop.getAttribute(attribute));
}
function renderContracts(changedGroup) {
  const { tab, mode, access, contract } = jobSelection;
  const contractsTab = tab === 'contracts';
  const entry = CONTRACTS().find(item => item.id === (contractsTab ? contract : tab));
  const image = contractsTab ? 'contract' : tab;
  const title = contractsTab ? t(contract, jobLabels[contract]) : jobText(entry, 'name');
  const button = (group, key, selected, label = t(key, jobLabels[key])) =>
    `<button type="button" class="job-art" data-job-group="${group}" data-job-key="${key}" ${selected === undefined ? '' : `aria-pressed="${selected}"`}>${jobSprite(key + (selected ? '-on' : ''))}<span>${esc(label)}</span></button>`;
  const group = (name, keys, selected, label) =>
    `<div class="job-row job-${name}" role="group" aria-label="${esc(label)}">${keys.map(key => button(name, key, key === selected, name === 'difficulty' ? diffName(key) : undefined)).join('')}</div>`;
  const hero = `<article class="job-hero">${jobSprite('art-' + image)}<div><h3>${esc(title)}</h3><p>${esc(jobText(entry, 'rule'))}</p></div></article>`;
  const view = document.createElement('template');
  view.innerHTML = `
    ${group('tab', ['full', 'sabotage', 'contracts'], tab, t('select_a_job', 'Select a Job'))}
    <div class="job-content">
      ${contractsTab ? `<div class="job-contract-grid">${group('contract', ['daily', 'weekly', 'tournament'], contract, t('contracts', 'Contracts'))}${hero}</div>` : `
        ${hero}
        ${group('mode', ['solo', 'unranked', 'ranked'], mode, t('game_mode', 'Game mode'))}
        ${mode === 'unranked' ? group('access', ['public', 'private'], access, t('crew', 'Crew')) : ''}
        ${mode !== 'ranked' ? `<div class="job-ai"><strong>${esc(t('ai_difficulty', 'AI difficulty'))}</strong>${group('difficulty', ['easy', 'normal', 'hard'], prefDiff, t('ai_difficulty', 'AI difficulty'))}</div>` : `<p class="job-ranked-note" role="status">${esc(t('job.ranked_unavailable', 'Ranked multiplayer is not available yet.'))}</p>`}
      `}
    </div>
    <div class="job-launch">${mode === 'ranked' && !contractsTab ? '' : button('launch', contractsTab ? 'launch' : 'start')}</div>`;
  const root = $('contracts');
  if (!root.firstElementChild || !changedGroup) {
    root.replaceChildren(view.content);
    return;
  }
  if (changedGroup === 'difficulty' || changedGroup === 'access') {
    for (const next of view.content.querySelectorAll(`[data-job-group="${changedGroup}"]`)) {
      const current = root.querySelector(`[data-job-group="${changedGroup}"][data-job-key="${next.dataset.jobKey}"]`);
      updateJobButton(current, next);
    }
    return;
  }
  const nextTab = view.content.querySelector('.job-tab');
  for (const next of nextTab.children) {
    const current = root.querySelector(`.job-tab [data-job-key="${next.dataset.jobKey}"]`);
    updateJobButton(current, next);
  }
  const nextContent = view.content.querySelector('.job-content');
  const currentContent = root.querySelector('.job-content');
  const nextLaunch = view.content.querySelector('.job-launch');
  currentContent.replaceWith(nextContent);
  const currentLaunch = root.querySelector('.job-launch');
  if (!nextLaunch.isEqualNode(currentLaunch)) currentLaunch.replaceWith(nextLaunch);


}
$('contracts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-job-group]');
  if (!b) return;
  const { jobGroup, jobKey } = b.dataset;
  if (jobGroup !== 'launch') {
    if (b.getAttribute('aria-pressed') === 'true') return;
    if (jobGroup === 'difficulty') {
      prefDiff = jobKey;
      try { localStorage.setItem('sm_diff', prefDiff); } catch {}
      renderQuickSummary();
    } else jobSelection[jobGroup] = jobKey;
    sfx('blip');
    renderContracts(jobGroup);
    $('contracts').querySelector(`[data-job-group="${jobGroup}"][data-job-key="${jobKey}"]`).focus({ preventScroll: true });
    return;
  }
  const { tab, mode, access, contract } = jobSelection;
  if (mode === 'ranked' && tab !== 'contracts') return;
  const c = CONTRACTS().find(item => item.id === (tab === 'contracts' ? contract : tab));
  try { localStorage.setItem('sm_job', c.id); } catch {}
  sfx('stamp');
  const opts = { difficulty: prefDiff, ...c.opts };
  if (testMode) { play(() => openCouch(opts)); return; }
  if (tab === 'contracts' && contract === 'tournament' && !gate?.token) {
    pendingAction = () => connect(null, { solo: true, ...opts });
    openSheet('hire');
    return;
  }
  play(() => {
    if (tab === 'contracts' || mode === 'solo') return connect(null, { solo: true, ...opts });
    if (access === 'public') return quickPlay({ ...opts, quick: `job-${tab}-${prefDiff}` });
    return connect(null, opts);
  });
});
// each "·" phrase stays whole, so the line only wraps between phrases
function renderQuickSummary() { $('qp-summary').textContent = t('qp.summary', 'Standard Move · {level} AI · 3 min · up to 4 movers', { level: diffName(prefDiff) }).split(' · ').map(part => part.replaceAll(' ', '\u00a0')).join('\u00a0· '); }

// ---------- the Locker: mover + suit (saved on this device, sent when joining; looks only) ----------
let lockerSuit = null;
let suitPage = 0;
let lockerDraft = null;
let gearSlot = 'hat';
let gearPage = 0;
let colorRegion = 'suit';
const lockerColorLabels = { suit: 'Primary', trim: 'Trim', skin: 'Skin', hat: 'Headwear', pack: 'Backpack' };
const lockerSwatchIndices = { suit: [0,1,4,6,9], trim: [5,10,3,8,13], skin: [11,10,0,1,2], hat: [4,3,5,6,13], pack: [7,0,12,8,4] };
const lockerTab = () => document.querySelector('.locker-tabs [aria-pressed=true]')?.dataset.uiTab || 'movers';
function refreshLockerPreview() {
  if (!lockerIsOpen()) return;
  const tab = lockerTab();
  const customizing = tab === 'colors' || tab === 'gear';
  const id = customizing ? 'custom' : (tab === 'movers' && pickView.peek) || prefChar || 'nova';
  const suit = tab === 'suits' ? lockerSuit || prefSuit : prefSuit;
  const custom = customizing ? encodeLoadout(lockerDraft ||= readCustomLoadout()) : id === 'custom' ? customOpts().custom : null;
  const stage = $('locker-stage');
  const figure = $('locker-figure');
  stage.dataset.lockerTab = tab;
  if (scene.demoMode && scene.level) {
    unmountLockerPreview();
    figure.replaceChildren();
    stage.classList.add('locker-home-scene');
    scene.showLobbyCrew([{ playerId: 'locker', id, suit, custom, name: '', selected: true }], stage);
    return;
  }
  stage.classList.remove('locker-home-scene');
  if (!figure.querySelector('canvas')) figure.innerHTML = id === 'custom' ? customBadge() : portrait(id);
  mountLockerPreview(figure, id, SUITS.find(item => item.id === suit)?.color, custom, makeMover);
}
// spin the big mover on Home and in the Locker: drag it, tap it, mouse wheel / side scroll, or the right stick
let menuDrag = null, menuSpin = 0;
function menuMover() {
  if (!scene.demoMode) return null;
  if (lockerIsOpen()) return { id: 'locker', stage: $('locker-stage') };
  if ($('home').classList.contains('hidden') || document.body.classList.contains('sheet-on')) return null;
  return { id: 'home', stage: $('home-display').firstElementChild };
}
function overMenuMover(event) {
  const menu = menuMover();
  if (!menu || event.target.closest?.('button, a, input, select, label, summary, .badge, nav')) return null;
  const r = menu.stage.getBoundingClientRect();
  return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom ? menu : null;
}
addEventListener('pointerdown', event => {
  const menu = event.button === 0 && overMenuMover(event);
  if (menu) { menuDrag = { id: menu.id, pointer: event.pointerId, x: event.clientX, moved: 0 }; menuSpin = 0; }
});
addEventListener('pointermove', event => {
  if (event.pointerId !== menuDrag?.pointer) return;
  const dx = event.clientX - menuDrag.x;
  menuDrag.x = event.clientX; menuDrag.moved += Math.abs(dx);
  scene.rotateLobbyMover(dx * .018, menuDrag.id);
});
addEventListener('pointerup', event => {
  if (event.pointerId !== menuDrag?.pointer) return;
  if (menuDrag.moved < 4) menuSpin = Math.PI * 2; // a tap: one full turn
  menuDrag = null;
});
addEventListener('pointercancel', () => { menuDrag = null; });
addEventListener('wheel', event => {
  const menu = overMenuMover(event);
  if (!menu || event.ctrlKey) return;
  event.preventDefault();
  scene.rotateLobbyMover((event.deltaX || event.deltaY) * .01, menu.id);
}, { passive: false });
function spinMenuMover(dt) {
  const menu = menuMover();
  if (!menu) { menuSpin = 0; return; }
  const axis = activePad()?.axes[2] || 0; // right stick: the menus move with the left stick
  let angle = Math.abs(axis) > 0.18 ? axis * dt * 3.2 : 0;
  if (menuSpin) { const step = Math.min(menuSpin, dt * 9); menuSpin -= step; angle += step; }
  if (angle) scene.rotateLobbyMover(angle, menu.id);
}
// keyboard / controller on the big mover: left and right choose, Enter or A equips (only on the Movers tab)
$('locker-figure').addEventListener('navstep', event => {
  if (lockerTab() !== 'movers') return;
  event.preventDefault();
  $('locker-stage').querySelector(`[data-locker-step="${event.detail}"]`).click();
});
const equipPreview = () => { if (lockerTab() === 'movers') $('locker-screen').querySelector('[data-equip-preview]')?.click(); $('locker-figure').focus({ preventScroll: true }); };
$('locker-figure').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); equipPreview(); } });
$('locker-figure').addEventListener('click', event => { if (!event.isTrusted) equipPreview(); }); // the controller's A button
const lockerHex = value => `#${value.toString(16).padStart(6, '0')}`;
const gearLabels = { hat: 'Head', face: 'Face', back: 'Backpack', body: 'Body' };
const gearDisplaySlots = { hat: 'Head', face: 'Face', back: 'Backpack', handheld: 'Handheld', badge: 'Badge', charm: 'Charm' };
const lockerPartLabel = part => part?.id === 'plain' ? 'No face gear' : part?.label;
function selectLockerGear(slot) {
  gearSlot = slot;
  gearPage = Math.max(0, Math.floor(PARTS[slot].findIndex(part => part.id === lockerDraft[slot]) / 4));
}
function renderLockerOptions() {
  const tab = lockerTab();
  if (tab !== 'colors' && tab !== 'gear') return;
  lockerDraft ||= readCustomLoadout();
  if (tab === 'colors') {
    $('locker-colors').innerHTML = `<section class="locker-inventory"><h3>Color zones</h3>
      ${REGIONS.map(region => `<div class="locker-color-row"><label>${lockerColorLabels[region]} <input type="color" data-locker-color="${region}" value="${lockerHex(lockerDraft.colors[region])}"></label><span>${lockerSwatchIndices[region].map(index => {
        const color = SWATCHES[index];
        return `<button type="button" data-color-region="${region}" data-color-value="${color}" style="--swatch:${lockerHex(color)}" aria-label="${lockerColorLabels[region]} ${lockerHex(color)}" aria-pressed="${lockerDraft.colors[region] === color}"></button>`;
      }).join('')}</span></div>`).join('')}
      <label class="locker-spectrum"><span>Hue · ${lockerColorLabels[colorRegion]}</span><input type="range" min="0" max="359" value="${lockerHue(lockerDraft.colors[colorRegion])}" data-locker-hue><output style="--swatch:${lockerHex(lockerDraft.colors[colorRegion])}"></output></label>
      <h3>Palettes</h3><div class="locker-palettes">${['Classic','Ocean','Berry','Field'].map((label, index) => `<button type="button" data-palette="${index}">${label}</button>`).join('')}</div></section>
      <div class="locker-actions"><button type="button" class="locker-reset">Reset</button><button type="button" class="locker-primary locker-apply" data-apply-look>Apply Colors</button></div>`;
  } else {
    const parts = PARTS[gearSlot];
    const pages = Math.ceil(parts.length / 4);
    const selected = parts.find(part => part.id === lockerDraft[gearSlot]);
    setText('locker-gear-name', lockerPartLabel(selected) || gearLabels[gearSlot]);
    setText('locker-gear-description', `${gearLabels[gearSlot]} slot`);
    setText('locker-gear-details', selected?.from ? partLockText(gearSlot, selected.id) : 'Available for your custom mover.');
    $('locker-gear').innerHTML = `<section class="locker-inventory"><h3>Gear slots</h3>
      <div class="locker-gear-slots">${Object.entries(gearDisplaySlots).map(([key, label]) => `<button type="button" data-gear-slot="${key}" aria-pressed="${gearSlot === key}" ${PARTS[key] ? '' : 'disabled title="Unavailable in this build"'}>${label}</button>`).join('')}</div>
      <div class="locker-page"><h3>Inventory (${parts.length})</h3><div>
        <select class="locker-gear-filter" aria-label="Gear inventory category" data-gear-filter>${Object.entries(gearLabels).map(([key, label]) => `<option value="${key}" ${gearSlot === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <button type="button" data-gear-page="-1" aria-label="Previous gear page" ${gearPage === 0 ? 'disabled' : ''}>‹</button>
        <span aria-live="polite">${gearPage + 1}/${pages}</span>
        <button type="button" data-gear-page="1" aria-label="Next gear page" ${gearPage + 1 === pages ? 'disabled' : ''}>›</button>
      </div></div>
      <div class="locker-gear-parts">${parts.slice(gearPage * 4, gearPage * 4 + 4).map(part => {
        const unlocked = partUnlocked(gearSlot, part.id, myProfile);
        return `<button type="button" data-gear-part="${part.id}" aria-pressed="${lockerDraft[gearSlot] === part.id}" ${unlocked ? '' : 'disabled'}><span>${esc(lockerPartLabel(part))}</span>${unlocked ? '' : `<small>${esc(partLockText(gearSlot, part.id))}</small>`}</button>`;
      }).join('')}</div></section>`;
  }
}
function renderLocker() {
  keepFocus($('locker-chars'), () => { $('locker-chars').innerHTML = moverPicker({ mode: 'locker', sel: prefChar || 'nova', profile: myProfile, t }); });
  refreshLockerPreview();
  if (lockerIsOpen()) renderLockerOptions();
  const picked = lockerSuit || prefSuit;
  const suit = SUITS.find(item => item.id === picked);
  setText('locker-suit-name', suit?.label || 'Classic Suit');
  setText('locker-suit-status', picked === prefSuit ? 'Equipped' : suit && suitUnlocked(picked, myProfile) ? 'Ready to equip' : 'Locked');
  setText('locker-suit-details', suit?.wins ? `Unlocks after ${suit.wins} wins` : suit?.games ? `Unlocks after ${suit.games} moves` : 'Standard crew uniform');
  $('locker-equip-suit').disabled = !suit || picked === prefSuit || !suitUnlocked(picked, myProfile);
  setText('locker-equip-suit', picked === prefSuit ? 'Equipped' : suit && suitUnlocked(picked, myProfile) ? 'Equip Suit' : 'Locked');
  $('locker-equip-suit').classList.toggle('locker-equipped', picked === prefSuit);
  const suitPages = Math.ceil(SUITS.length / 6);
  setText('locker-suit-count', `Suits (${SUITS.filter(x => suitUnlocked(x.id, myProfile)).length}/${SUITS.length})`);
  setText('locker-suit-page', `${suitPage + 1}/${suitPages}`);
  document.querySelector('[data-suit-page="-1"]').disabled = suitPage === 0;
  document.querySelector('[data-suit-page="1"]').disabled = suitPage + 1 === suitPages;
  $('locker-suits').innerHTML = SUITS.slice(suitPage * 6, suitPage * 6 + 6).map(x => {
    const unlocked = suitUnlocked(x.id, myProfile);
    const need = x.cost ? `${x.cost} credits` : x.wins ? `${x.wins} wins` : x.games ? `${x.games} moves` : '';
    return `<button type="button" class="lk-suit ${picked === x.id ? 'on' : ''} ${unlocked ? '' : 'locked'}" data-suit="${x.id}" aria-pressed="${picked === x.id}"><i class="locker-swatch" aria-hidden="true" style="--sc:#${(x.color ?? 0xf5f0e3).toString(16).padStart(6, '0')}"></i><b>${esc(x.label)}</b><small>${unlocked ? x.id === prefSuit ? 'Equipped' : '' : esc(need)}</small></button>`;
  }).join('');
  $('shop-credit').textContent = t('shop.balance', '{credits} crew credits', { credits: myProfile.credits || 0 });
  $('shop-suits').innerHTML = SHOP_SUITS.map(suit => {
    const owned = suitUnlocked(suit.id, myProfile);
    return `<button class="lk-suit" type="button" data-buy-suit="${suit.id}" ${owned ? 'disabled' : ''}><i class="locker-swatch" aria-hidden="true" style="--sc:#${suit.color.toString(16).padStart(6, '0')}"></i><b>${esc(suit.label)}</b><small>${owned ? t('shop.owned', 'Owned') : t('shop.cost', 'Buy · {credits}', { credits: suit.cost })}</small></button>`;
  }).join('');
}
$('shop-suits').onclick = async (event) => {
  const button = event.target.closest('[data-buy-suit]');
  if (!button || button.disabled) return;
  const status = $('shop-status');
  if (!gate?.account) { status.textContent = t('shop.signin', 'Clock in on this device to buy a suit.'); return; }
  if ($('shop-suits').dataset.pending) return;
  $('shop-suits').dataset.pending = '1';
  button.disabled = true;
  try {
    const response = await fetch(`${httpBase}/api/shop/suit`, {
      method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ id: button.dataset.buySuit }),
    });
    if (!response.ok) { status.textContent = response.status === 409 ? t('shop.short', 'You need more crew credits.') : t('shop.try', 'Purchase could not be completed. Try again.'); return; }
    Object.assign(myProfile, await response.json());
    renderLocker();
    status.textContent = t('shop.bought', 'Suit unlocked. Equip it in the Locker.');
  } catch {
    status.textContent = t('shop.try', 'Purchase could not be completed. Try again.');
  } finally {
    delete $('shop-suits').dataset.pending;
    button.disabled = false;
  }
};
initBuilder({ getProfile: () => myProfile, toast: (x) => toast(x), sfx: (n) => sfx(n), t, onChange: (c) => { if (prefChar === 'custom') { renderBadge(); if (room && snap?.phase === 'lobby') room.send('custom', { custom: c }); } }, onClose: () => { renderLocker(); renderBadge(); if (room && snap?.phase === 'lobby' && prefChar === 'custom') room.send('char', { id: 'custom', ...customOpts() }); }, onExit: () => lockerIsOpen() ? closeLocker() : closeSheet() });
// employee patches: earned on this device, shown on the badge (looks only)
const PATCHES = [
  { id: 'orientation', icon: '🎓', name: 'Orientation', how: 'Finish training', earned: () => stored('sm_trained') === '1' },
  { id: 'first', icon: '📦', name: 'First Job', how: 'Finish a moving contract', earned: () => (myProfile.games || 0) >= 1 },
  { id: 'ten', icon: '🏅', name: '10 Jobs', how: 'Finish 10 moving contracts', earned: () => (myProfile.games || 0) >= 10 },
  { id: 'streak', icon: '🔥', name: 'On a Roll', how: 'Finish the daily contract 3 days in a row', earned: () => (myStreak.best || 0) >= 3 },
];
function renderPatches() {
  const nodes = PATCHES.map(p => {
    const earned = p.earned();
    const div = document.createElement('div');
    div.className = `lk-patch ${earned ? 'on' : 'locked'}`;
    const icon = document.createElement('i');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = p.icon;
    const name = document.createElement('b');
    name.textContent = p.name;
    const small = document.createElement('small');
    small.textContent = earned ? 'Earned' : '🔒 ' + p.how;
    div.append(icon, name, small);
    return div;
  });
  $('locker-patches').replaceChildren(...nodes);
}
const lockerPane = $('locker-content');
const lockerIsOpen = () => !$('locker-screen').classList.contains('hidden');
let lockerLauncher;

function openLocker(launcher) {
  closeSheet();
  jobCloseAnimation?.cancel();
  show('sheet', false);
  document.body.classList.remove('sheet-on');
  lockerLauncher = launcher;
  lockerDraft = readCustomLoadout();
  lockerSuit = prefSuit;
  pickView.peek = null;
  show('home', false);
  show('locker-screen');
  scene.setMenuScreenAngle('locker');
  lockerPane.scrollTop = 0;
  renderLocker();
  renderPatches();
  $('locker-figure').focus({ preventScroll: true });
  sfx('open');
  track('locker_viewed');
}

function closeLocker({ returnHome = true } = {}) {
  if (!lockerIsOpen()) return;
  unmountLockerPreview();
  show('locker-screen', false);
  if (returnHome) {
    show('home');
    scene.setMenuScreenAngle('home');
    lockerLauncher?.focus({ preventScroll: true });
    sfx('close');
  }
  lockerLauncher = null;
}
lockerPane.addEventListener('change', event => {
  if (!event.target.hasAttribute('data-gear-filter')) return;
  selectLockerGear(event.target.value);
  renderLocker();
  lockerPane.querySelector('[data-gear-filter]')?.focus({ preventScroll: true });
});
function lockerHue(color) {
  const r = color >> 16, g = color >> 8 & 255, b = color & 255;
  const high = Math.max(r, g, b), span = high - Math.min(r, g, b);
  if (!span) return 0;
  const sector = high === r ? (g - b) / span : high === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return Math.round((sector + 6) * 60) % 360;
}
lockerPane.addEventListener('input', event => {
  const input = event.target;
  if (input.dataset.lockerColor) {
    colorRegion = input.dataset.lockerColor;
    lockerDraft.colors[colorRegion] = Number.parseInt(input.value.slice(1), 16);
    const spectrum = lockerPane.querySelector('.locker-spectrum');
    spectrum.querySelector('span').textContent = `Hue · ${lockerColorLabels[colorRegion]}`;
    spectrum.querySelector('input').value = lockerHue(lockerDraft.colors[colorRegion]);
  } else if (input.hasAttribute('data-locker-hue')) {
    const hue = Number(input.value) / 60;
    const channel = offset => Math.round(255 * Math.max(0, Math.min(1, Math.abs((hue + offset) % 6 - 3) - 1)));
    lockerDraft.colors[colorRegion] = (channel(0) << 16) | (channel(4) << 8) | channel(2);
    lockerPane.querySelector(`[data-locker-color="${colorRegion}"]`).value = lockerHex(lockerDraft.colors[colorRegion]);
  } else return;
  lockerPane.querySelector('.locker-spectrum output').style.setProperty('--swatch', lockerHex(lockerDraft.colors[colorRegion]));
  refreshLockerPreview();
});
lockerPane.addEventListener('click', event => {
  const b = event.target.closest('button');
  if (!b) return;
  if (b.dataset.lockerPage) {
    pickView.lockerPage += Number(b.dataset.lockerPage);
  } else if (b.dataset.lockerStep) {
    const index = CREW_ORDER.indexOf(pickView.peek || prefChar || 'nova');
    pickView.peek = CREW_ORDER[(index + Number(b.dataset.lockerStep) + CREW_ORDER.length) % CREW_ORDER.length];
    const ordered = [...CREW_ORDER.filter(id => charUnlocked(id, myProfile)), ...CREW_ORDER.filter(id => !charUnlocked(id, myProfile))];
    pickView.lockerPage = Math.floor(ordered.indexOf(pickView.peek) / 6);
  } else if (b.hasAttribute('data-edit') || b.dataset.char === 'custom') {
    pickView.peek = null;
    prefChar = 'custom';
    try { localStorage.setItem('sm_char', prefChar); } catch {}
    renderBadge();
    openBuilder();
    return;
  } else if (b.hasAttribute('data-equip-preview')) {
    if (!pickView.peek || !charUnlocked(pickView.peek, myProfile)) return;
    prefChar = pickView.peek;
    pickView.peek = null;
    try { localStorage.setItem('sm_char', prefChar); } catch {}
    renderBadge();
  } else if (b.classList.contains('lk-char')) {
    pickView.peek = b.dataset.char;
  } else if (b.dataset.suit) {
    lockerSuit = b.dataset.suit;
  } else if (b.dataset.suitPage) {
    suitPage += Number(b.dataset.suitPage);
  } else if (b.id === 'locker-equip-suit') {
    if (!lockerSuit || !suitUnlocked(lockerSuit, myProfile)) return;
    prefSuit = lockerSuit;
    try { localStorage.setItem('sm_suit', prefSuit); } catch {}
    renderBadge();
  } else if (b.dataset.colorRegion) {
    colorRegion = b.dataset.colorRegion;
    lockerDraft.colors[colorRegion] = Number(b.dataset.colorValue);
  } else if (b.dataset.palette !== undefined) {
    const palettes = [[0xff8a3d,0x1d2b6b,0xffc6a5,0x1d2b6b,0x9aa0a6],[0x2ec4b6,0x3a86ff,0xe8d6a8,0x1d2b6b,0x2ec4b6],[0x8d5bff,0xe63946,0xffc6a5,0x252826,0x8d5bff],[0x39ff88,0x6b4a2b,0xc68642,0x252826,0xf4b400]];
    REGIONS.forEach((region, index) => { lockerDraft.colors[region] = palettes[Number(b.dataset.palette)][index]; });
  } else if (b.classList.contains('locker-reset')) {
    lockerDraft.colors = defaultLoadout().colors;
  } else if (b.dataset.gearSlot) {
    if (!PARTS[b.dataset.gearSlot]) return;
    selectLockerGear(b.dataset.gearSlot);
  } else if (b.dataset.gearPage) {
    gearPage += Number(b.dataset.gearPage);
  } else if (b.dataset.gearPart) {
    if (!partUnlocked(gearSlot, b.dataset.gearPart, myProfile)) return;
    lockerDraft[gearSlot] = b.dataset.gearPart;
  } else if (b.hasAttribute('data-remove-suit')) {
    lockerSuit = SUITS[0].id;
    suitPage = 0;
  } else if (b.hasAttribute('data-remove-gear')) {
    lockerDraft[gearSlot] = PARTS[gearSlot][0].id;
    gearPage = 0;
  } else if (b.hasAttribute('data-apply-look')) {
    if (lockerTab() === 'colors') saveCustomLoadout({ ...readCustomLoadout(), colors: lockerDraft.colors });
    else {
      const current = readCustomLoadout();
      for (const slot of Object.keys(gearLabels)) current[slot] = lockerDraft[slot];
      saveCustomLoadout(current);
    }
    prefChar = 'custom';
    try { localStorage.setItem('sm_char', prefChar); } catch {}
    renderBadge();
  } else return;
  sfx('blip');
  renderLocker();
});

// ---------- sheets: one menu page at a time ----------
const SHEET_TITLE = { hire: 'Starside Intergalactic · New hire form', jobs: 'Play Modes', train: 'Play Modes', friends: 'Social', record: 'Crew & Record', rewards: 'Rewards', settings: 'Settings', couch: 'Play Modes' };
const SHEET_KEY = { hire: 'sheet.hire', jobs: 'play_modes', train: 'play_modes', friends: 'social', record: 'crew_record', rewards: 'rewards', settings: 'settings', couch: 'play_modes' };
const sheetTitle = (name) => (SHEET_TITLE[name] ? t(SHEET_KEY[name], SHEET_TITLE[name]) : '');
// Play Modes (Solo & Online / Couch Co-op / Training) and Crew & Record (Locker / Employee Record) are hubs: one heading, a tab row, the old panes underneath
const HUB = { jobs: 'modes', couch: 'modes', train: 'modes', record: 'crew' };
function syncHub(name) {
  const hub = HUB[name];
  for (const nav of document.querySelectorAll('#sheet .hub-tabs')) {
    nav.hidden = nav.dataset.hub !== hub;
    for (const b of nav.querySelectorAll('[data-hub-pane]')) b.setAttribute('aria-pressed', String(b.dataset.hubPane === name));
  }
}
const SHEET_EVENT = { jobs: 'job_board_viewed', record: 'record_viewed', rewards: 'rewards_viewed', settings: 'settings_viewed' };
const SHEET_MENU_SCREEN = { jobs: 'play', train: 'play', couch: 'play', friends: 'social', rewards: 'rewards', record: 'locker', settings: 'settings', hire: 'account' };
let sheetOpen = null;
const keysPane = () => document.querySelector('.gm-pane[data-pane="keys"]');
let jobCloseAnimation;
function openSheet(name) {
  if (testMode && ['hire', 'friends', 'rewards', 'record'].includes(name)) return;
  // the sign-up form asks for a name and email: ask the age first (the test build has its own parental consent)
  if (name === 'hire' && !testMode && stored('sm_age') !== 'adult') return ageCheck({ onAdult: () => openSheet('hire'), onChild: playAsChild });
  jobCloseAnimation?.cancel();
  if (sheetOpen === 'settings' && name !== 'settings') keysBack();
  sheetOpen = name;
  $('sheet-title').textContent = sheetTitle(name); syncHub(name); smSetSheet(name);
  scene.setMenuScreenAngle(SHEET_MENU_SCREEN[name] || 'home');
  for (const p of document.querySelectorAll('#sheet .pane')) show(p, p.dataset.pane === name);
  for (const b of document.querySelectorAll('.sl-nav [data-sheet]')) b.setAttribute('aria-current', String(b.dataset.sheet === name));
  if (name === 'jobs') renderContracts();
  if (name === 'record') { renderRecord(); loadHome(); }
  if (name === 'rewards') loadRewards();
  if (name === 'friends') { renderFriends(); loadSocial(); }
  if (name === 'couch') { couch.watch(true); renderCouchSheet(); }
  if (name === 'settings') { syncSettings(); const k = keysPane(); if (k) $('settings-keys').append(...k.childNodes); renderKeyHelp?.(); renderPadList?.(); }
  if (name === 'hire' && gate) { $('gate-name').value ||= gate.name || ''; }
  show('sheet', true); document.body.classList.add('sheet-on'); sfx('open');
  if (SHEET_EVENT[name]) track(SHEET_EVENT[name]);
  (document.querySelector(`#sheet .pane[data-pane="${name}"] input, #sheet .pane[data-pane="${name}"] button`) || $('sheet-close')).focus({ preventScroll: true });
}
function keysBack() { const k = keysPane(); if (k && $('settings-keys').childNodes.length) k.append(...$('settings-keys').childNodes); }
function closeSheet() {
  if (!sheetOpen) return;
  if (sheetOpen === 'couch' && !couchRun) couch.watch(false);
  if (sheetOpen === 'settings') keysBack();
  if (sheetOpen === 'hire') pendingAction = null;
  const animateJobs = sheetOpen === 'jobs' && document.documentElement.classList.contains('jmi-v3')
    && !document.documentElement.classList.contains('calm') && !$('home').classList.contains('hidden');
  sheetOpen = null;
  smSetSheet(null);
  if (!room) scene.setMenuScreenAngle(lockerIsOpen() ? 'locker' : 'home');
  const hideSheet = () => { show('sheet', false); document.body.classList.remove('sheet-on'); };
  if (animateJobs) {
    jobCloseAnimation?.cancel();
    jobCloseAnimation = $('sheet').querySelector('.sheet-paper').animate(
      [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(12px)' }],
      { duration: 140, easing: 'ease-in', fill: 'forwards' },
    );
    jobCloseAnimation.onfinish = () => {
      hideSheet();
      jobCloseAnimation.cancel();
    };
  } else hideSheet();
  sfx('close');
  for (const b of document.querySelectorAll('.sl-nav [data-sheet]')) b.setAttribute('aria-current', 'false');
}
const launchCouchLobby = (opts = {}) => play(() => startCouch(opts));
for (const id of ['btn-locker', 'badge-photo']) $(id).onclick = event => openLocker(event.currentTarget);
$('locker-back').onclick = () => closeLocker();
$('sheet-close').onclick = () => closeSheet();
initStarsideMenu({ openSheet, closeSheet, startCouch: () => launchCouchLobby(), simLab: () => openSimLab({ base: httpBase, shoot: () => new Promise(done => { scene.shot = done; }), setLevel: (level) => room?.send('botLevel', { level }) }), onScreenChange: (screen) => { if (!room) scene.setMenuScreenAngle(screen); }, t, test: () => testMode });
$('btn-train-go').onclick = () => $('btn-train').click();
for (const b of document.querySelectorAll('#sheet [data-hub-pane]')) b.addEventListener('click', () => (b.dataset.hubPane === 'couch' ? launchCouchLobby() : openSheet(b.dataset.hubPane)));
$('hub-locker').onclick = (event) => { closeSheet(); $('btn-locker').click(); };
$('sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
for (const b of document.querySelectorAll('.sl-nav [data-sheet]')) b.addEventListener('click', () => (b.dataset.sheet === 'couch' ? launchCouchLobby() : (sheetOpen === b.dataset.sheet ? closeSheet() : openSheet(b.dataset.sheet))));
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || room || $('cb')) return;
  if (lockerIsOpen()) { e.preventDefault(); closeLocker(); }
  else if (sheetOpen) { e.preventDefault(); closeSheet(); }
});
let homeMoverDirty = true;
function renderBadge() {
  homeMoverDirty = true;
  $('badge-photo').innerHTML = prefChar === 'custom' ? customBadge() : portrait(prefChar && charUnlocked(prefChar, myProfile) ? prefChar : 'nova');
  if (testMode) {
    $('home-hi').textContent = 'Test build';
    $('home-rank').textContent = 'Offline couch mode · Players 1–4';
    show('btn-clockin', false);
    $('home-badge').classList.toggle('in', true);
    return;
  }
  $('home-hi').textContent = (gate?.name || t('m.b.not', 'Not clocked in yet')) + (gate ? ' ' + PATCHES.filter(p => p.earned()).map(p => p.icon).join('') : '');
  $('home-rank').textContent = gate ? `${rankFor(myProfile.xp || 0).name} · ${myProfile.xp || 0} XP` : t('m.b.look', 'Look around, then clock in to play');
  $('btn-clockin').textContent = gate ? t('m.b.account', 'Account') : t('clock_in', 'Clock in');
  $('home-badge').classList.toggle('in', !!gate);
}
// ---------- friends and invites ----------
async function loadSocial() {
  if (!gate?.token || !gate.account) { renderFriends(); return; } // (friends need an account proven on this device: show the sign-in prompt instead of a blank code)
  if (document.hidden) return;
  try {
    const r = await fetch(`${httpBase}/api/friends`, { headers: authHeaders() });
    if (!r.ok) return;
    const before = social.incoming.length; social = await r.json();
    if (social.incoming.length > before && !snap) { toast('📨 ' + t('fr.new_request', 'New friend request: open Play with Friends to accept')); sfx('coin'); }
    renderFriends(); renderInviteBanner();
    if (snap?.phase === 'lobby' && room) { try { renderLobby(snap, meNow()); } catch (e) { console.error('lobby redraw', e.message); } } // the crew list shows Friend / + Friend from this list
  } catch {}
}
setInterval(() => { if (gate?.token && !(snap && (snap.phase === 'playing' || snap.phase === 'meeting' || snap.phase === 'countdown'))) loadSocial(); }, 12000);
const isHomeScreenApp = () => { try { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; } catch { return false; } };
function renderFriends() {
  const ok = !!(gate?.token && gate.account);
  show('fr-signin', !ok); show('fr-me', ok);
  const inNoProof = !ok && !!gate?.token; // clocked in, but this device never confirmed the email (older sign-in)
  if (!ok) { setText('fr-signin-title', inNoProof ? t('fr.confirm_title', 'Confirm your email to unlock friends') : t('fr.signin_title', 'Sign in to get your friend code')); setText('fr-signin-btn', inNoProof ? t('fr.confirm_btn', 'Email me a code') : t('clock_in', 'Clock in')); }
  if (!ok) setText('fr-signin-note', inNoProof ? t('fr.confirm_note', 'You are clocked in as {name}, but this device has not confirmed your email yet. We will send a 6-digit code to {email}.', { name: gate.name || '', email: gate.email || 'your email' }) : isHomeScreenApp() ? t('fr.signin_app', 'The Home Screen app keeps its own sign-in, separate from Safari. Clock in once here and your friend code will show up.') : t('fr.signin_note', 'Your friend code belongs to your account. Clock in on this device to see it and to add friends.'));
  $('fr-code').value = social.code || '';
  show('fr-requests', social.incoming.length > 0);
  { const n = social.incoming.length + social.invites.length, b = $('fr-badge'); b.textContent = n ? String(n) : ''; show('fr-badge', n > 0); b.setAttribute('aria-label', n ? t('fr.badge', '{n} waiting', { n }) : ''); }
  show('fr-link-slip', ok);
  $('fr-req-list').innerHTML = social.incoming.map(f => `<li><b>${esc(f.name)}</b><span><button class="rowbtn" data-fr-accept="${esc(f.code)}">Accept</button><button class="rowbtn" data-fr-remove="${esc(f.code)}">Decline</button></span></li>`).join('');
  $('fr-list').innerHTML = social.friends.map(f => `<li><b>${esc(f.name)}</b><button class="rowbtn" data-fr-remove="${esc(f.code)}" aria-label="Remove ${esc(f.name)} from friends">Remove</button></li>`).join('')
    + social.outgoing.map(f => `<li class="pending"><b>${esc(f.name)}</b><span class="rowtag">Request sent</span></li>`).join('');
  show('fr-empty', social.friends.length + social.outgoing.length === 0);
}
function renderInviteList(s) { // lobby: invite a friend to this crew
  const host = s?.players && s.players.some(p => p.id === myId);
  const list = social.friends.filter(f => !s.players.some(p => p.name === f.name));
  show('invite-sec', !!host && !!gate?.token && social.friends.length > 0 && s.phase === 'lobby');
  $('invite-list').innerHTML = list.length ? list.map(f => `<button class="rowbtn" data-invite="${esc(f.code)}">Invite ${esc(f.name)}</button>`).join('') : '<p class="fine">Everyone you know is already here.</p>';
}
let bannerRoom = null;
function renderInviteBanner() {
  const inv = social.invites.find(i => i.room !== room?.roomId && i.room !== bannerDismissed);
  if (!inv || (snap && (snap.phase === 'playing' || snap.phase === 'meeting' || snap.phase === 'countdown'))) { show('invite-banner', false); bannerRoom = null; return; }
  if (bannerRoom !== inv.room) { bannerRoom = inv.room; sfx('coin'); }
  setText('invite-text', `${inv.from} invited you to their crew`); show('invite-banner', true);
}
let bannerDismissed = null;
$('invite-x').onclick = () => { bannerDismissed = bannerRoom; show('invite-banner', false); fetch(`${httpBase}/api/invites/dismiss`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ room: bannerRoom }) }).catch(() => {}); };
$('invite-join').onclick = async () => {
  const id = bannerRoom; if (!id) return;
  show('invite-banner', false); track('referral_joined');
  fetch(`${httpBase}/api/invites/dismiss`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ room: id }) }).catch(() => {});
  if (room) await leaveToMenu(false);
  play(() => connect(id));
};
$('fr-signin-btn').onclick = () => {
  pendingAction = () => openSheet('friends'); openSheet('hire');
  if (gate?.token && gate.email) { $('gate-name').value = gate.name || $('gate-name').value; $('gate-email').value = gate.email; $('gate-form').requestSubmit(); } // already clocked in: just send the code
};
$('fr-link-show').onclick = async () => {
  try { const r = await fetch(httpBase + '/api/link/create', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: '{}' }); const j = await r.json(); if (!r.ok) throw new Error(j.error);
    setText('fr-link-out', t('fr.link_out', 'Type {code} on the other device within 5 minutes.', { code: j.code })); show('fr-link-out', true);
  } catch (e) { toast(e.message || 'Could not make a link code'); }
};
$('fr-link-btn').onclick = async () => {
  $('fr-link-err').textContent = '';
  try {
    const r = await fetch(httpBase + '/api/link/redeem', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: $('fr-link-code').value }) }); const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Could not link. Try again.');
    rememberAccount(j.email, j.account); gate = j; guest = null; try { localStorage.setItem('sm_gate', JSON.stringify(j)); } catch {}
    sfx('stamp'); route(); renderFriends(); loadSocial(); toast('✅ ' + t('fr.linked', 'Linked: you are clocked in as {name}', { name: j.name }));
  } catch (e) { $('fr-link-err').textContent = /fetch|network/i.test(e.message) ? 'Can’t reach the game right now.' : e.message; }
};
$('fr-copy').onclick = async () => { try { await navigator.clipboard.writeText(social.code); $('fr-copy').textContent = 'Copied!'; setTimeout(() => ($('fr-copy').textContent = 'Copy'), 1500); } catch { $('fr-code').select(); } };
$('fr-add').onclick = async () => {
  const code = $('fr-add-code').value.trim(); $('fr-err').textContent = '';
  if (!code) return;
  if (!gate?.token) { pendingAction = null; openSheet('hire'); return; }
  try {
    const r = await fetch(`${httpBase}/api/friends/add`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ code }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not add them.');
    $('fr-add-code').value = '';
    toast(j.result === 'friends' ? '🤝 You are friends now!' : j.result === 'sent' ? '📨 Friend request sent' : j.result === 'self' ? 'That is your own code.' : 'Already on your list.');
    track('friend_invited'); loadSocial();
  } catch (err) { $('fr-err').textContent = err.message; }
};
document.addEventListener('click', async (e) => {
  const acc = e.target.closest('[data-fr-accept]'), rem = e.target.closest('[data-fr-remove]');
  if (acc) { await fetch(`${httpBase}/api/friends/add`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ code: acc.dataset.frAccept }) }); toast('🤝 You are friends now!'); loadSocial(); }
  else if (rem) { await fetch(`${httpBase}/api/friends/remove`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ code: rem.dataset.frRemove }) }); loadSocial(); }
  const ren = e.target.closest('[data-rename]');
  if (ren) { const sl = couchRun?.slots.find(x => x.id === ren.dataset.rename); const nm = sl && prompt('Name for this player (16 letters at most):', snap?.players.find(p => p.id === sl.id)?.name || ''); if (nm && nm.trim()) { sl.room.send('name', { name: nm.trim() }); couchNameSave(sl.slot, nm.trim()); } return; }
  const fr = e.target.closest('[data-friend]'), kick = e.target.closest('[data-kick]'), unk = e.target.closest('[data-unkick]'), inv = e.target.closest('[data-invite]');
  if (fr && room) { room.send('friendReq', { id: fr.dataset.friend }); fr.disabled = true; fr.textContent = 'Sent'; }
  if (kick && room) { const name = kick.getAttribute('aria-label').replace(/^(Kick|Remove) | from the crew$/g, ''); if (confirm(`Remove ${name} from the crew? They won't be able to rejoin with this code until you clear the kicked list.`)) room.send('kick', { id: kick.dataset.kick }); }
  if (unk && room) room.send('unkick', { id: unk.dataset.unkick });
  if (inv && room) { room.send('inviteFriend', { code: inv.dataset.invite }); inv.disabled = true; inv.textContent = 'Invited ✓'; track('friend_invited'); }
});
$('btn-kick-clear').onclick = () => { room?.send('kickClear'); toast('✅ Kicked list cleared'); };

// ---------- Rewards: real-world employee benefits earned by finishing jobs (server-issued codes) ----------
const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); } catch { return iso.slice(0, 10); } };
async function loadRewards() {
  $('rw-list').innerHTML = gate?.token ? '<p class="fine">Checking your benefits…</p>' : '<p class="fine">Clock in and finish a moving contract to earn your own reward code.</p>';
  if (!gate?.token) return;
  try {
    const j = await (await fetch(`${httpBase}/api/rewards`, { headers: authHeaders() })).json();
    if (j.campaign) { setText('rw-pct', `${j.campaign.offer.match(/\d+%/)?.[0] || ''} off`.trim()); setText('rw-area', `${j.campaign.area}.`); }
    if (!j.signedIn) { $('rw-list').innerHTML = '<p class="fine">On a new device: sign in again with the code we email you to see your rewards here.</p>'; return; }
    $('rw-list').innerHTML = j.rewards.length ? j.rewards.map(r => `<article class="reward ${r.claimed ? 'claimed' : ''} ${r.expired ? 'expired' : ''}">
      <span class="stamp">${r.expired ? 'Expired' : r.claimed ? 'Claimed' : 'Earned'}</span>
      <b class="rw-big">${esc(r.offer)}</b>
      <p class="fine">${esc(r.area)} · valid until ${esc(fmtDate(r.expires_at))}. ${esc(r.terms)}</p>
      ${r.code ? `<p class="rw-code">Your code <b>${esc(r.code)}</b></p>` : ''}
      ${r.expired ? '' : `<button class="stamp-btn" data-claim="${esc(r.id)}">${r.claimed ? 'Book with this code' : 'Claim reward'}</button>`}
    </article>`).join('') : '';
    show('rw-how', !j.rewards.some(r => !r.expired));
  } catch { $('rw-list').innerHTML = '<p class="err">Couldn’t load your rewards. Check your signal and try again.</p>'; }
}
$('rw-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-claim]'); if (!b) return;
  b.disabled = true;
  try {
    const r = await fetch(`${httpBase}/api/rewards/claim`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ id: b.dataset.claim }) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || 'Could not claim it.');
    track('reward_claimed'); sfx('stamp');
    await loadRewards();
    window.open(j.bookUrl, '_blank', 'noopener'); track('estimate_requested');
    show('interest', true); $('interest').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) { toast(err.message); b.disabled = false; }
});
// the optional "next move" form (never required to keep playing)
$('int-when').addEventListener('change', () => { const v = $('interest').querySelector('[name=when]:checked')?.value; show('int-more', !!v && v !== 'playing' && v !== 'unsure'); });
$('int-contact').addEventListener('change', () => show('int-phone-row', $('int-contact').value !== 'email'));
$('int-skip').onclick = () => show('interest', false);
$('interest').addEventListener('submit', async (e) => {
  e.preventDefault(); $('int-err').textContent = '';
  const when = $('interest').querySelector('[name=when]:checked')?.value;
  if (!when) { $('int-err').textContent = 'Pick one, or tap Skip.'; return; }
  const zip = $('int-zip').value.trim();
  if (zip && !/^\d{5}$/.test(zip)) { $('int-err').textContent = 'A ZIP code is 5 digits.'; $('int-zip').focus(); return; }
  const body = { timeframe: when, date: $('int-date').value || undefined, zip: zip || undefined, services: [...$('interest').querySelectorAll('fieldset input:checked')].map(i => i.value), contact: $('int-contact').value, phone: $('int-phone').value || undefined };
  try {
    const r = await fetch(`${httpBase}/api/interest`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not send. Try again.');
    if (when !== 'playing') track('moving_interest_submitted');
    show('interest', false); toast(when === 'playing' ? '👍 Got it. Enjoy the game!' : '📋 Thanks! Starside has your moving plans.'); sfx('stamp');
  } catch (err) { $('int-err').textContent = err.message; }
});

function renderRecord() {
  const rk = rankFor(myProfile.xp || 0);
  $('home-stats').innerHTML = gate ? `<div class="rankcard"><small>Employee rank</small><b>${esc(rk.name)}</b><div class="rankbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(rk.progress * 100)}"><i style="width:${Math.round(rk.progress * 100)}%"></i></div><span>${rk.next ? `${(rk.next.xp - (myProfile.xp || 0)).toLocaleString()} XP to ${esc(rk.next.name)}` : 'Top of the company. Galactic legend.'}</span></div><dl class="manifest"><div><dt>Experience</dt><dd>${(myProfile.xp || 0).toLocaleString()} XP</dd></div><div><dt>Moves completed</dt><dd>${myProfile.games}</dd></div><div><dt>Wins</dt><dd>${myProfile.wins}</dd></div><div><dt>Pieces loaded</dt><dd>${myProfile.loaded}</dd></div><div><dt>Movers unlocked</dt><dd>${CREW_ORDER.filter(k => charUnlocked(k, myProfile)).length}/${CREW_ORDER.length}</dd></div><div><dt>Suits unlocked</dt><dd>${SUITS.filter(x => suitUnlocked(x.id, myProfile)).length}/${SUITS.length}</dd></div></dl>`
    : '<p class="fine">Clock in to start your employee record: moves, wins and the pieces you load are saved to it.</p>';
}

async function loadHome() {
  if (testMode) { renderBadge(); return; }
  renderBoards(); loadStreak();
  if (!gate?.token) { renderBadge(); renderRecord(); return; }
  try {
    const r = await fetch(`${httpBase}/api/profile`, { headers: authHeaders() });
    if (r.ok) myProfile = await r.json();
    else if (r.status === 401) { // an old sign-in from before emails were checked: clock in again (with a code)
      try { localStorage.removeItem('sm_gate'); } catch {}
      const old = gate; gate = null; route(); openSheet('hire');
      if (old) { $('gate-name').value = old.name || ''; $('gate-email').value = old.email || ''; }
      $('gate-err').textContent = 'Please clock in again: we now check it’s really your email.';
      return;
    }
  } catch {}
  renderBadge(); if (sheetOpen === 'record') renderRecord(); if (lockerIsOpen()) renderLocker();
}
// boards: Daily / Weekly, among everyone or just friends
let boardKind = 'daily', boardWho = 'all';
const boardKey = () => boardKind === 'weekly' ? weekKey() : boardKind === 'daily' ? todayUTC() : rankedKey(boardKind);
async function renderBoard(el, day, n, who = 'all') {
  const query = `${day}|${who}`; el.dataset.boardQuery = query; // a slower, older request must not overwrite a newer one
  try {
    const friends = who === 'friends' && gate?.token;
    const r = await fetch(`${httpBase}/api/leaderboard${friends ? '/friends' : ''}?day=${day}`, { headers: friends ? authHeaders() : {} });
    const { rows = [] } = await r.json();
    if (el.dataset.boardQuery !== query) return;
    const kind = day.startsWith('season-') ? 'season' : day.startsWith('tournament-') ? 'tournament' : /W/.test(day) ? 'weekly' : 'daily';
    const title = t(kind === 'season' || kind === 'tournament' ? 'board.' + kind : kind, kind);
    const empty = friends ? t('board.friendsEmpty', 'No friends have posted a score for this contract.')
      : t('board.empty', 'No scores yet. Be the first!');
    el.innerHTML = rows.length ? `🏆 ${esc(title)}<ol>${rows.slice(0, n).map(x => `<li class="${x.me || x.name === gate?.name ? 'me' : ''}">${esc(x.name)} · ${x.score} pts</li>`).join('')}</ol>`
      : `<span class="fine">${esc(empty)}</span>`;
  } catch { if (el.dataset.boardQuery === query) el.innerHTML = ''; }
}
function renderBoards() {
  for (const b of document.querySelectorAll('[data-board-kind]')) b.classList.toggle('on', b.dataset.boardKind === boardKind);
  for (const b of document.querySelectorAll('[data-board-who]')) b.classList.toggle('on', b.dataset.boardWho === boardWho);
  $('daily-label').textContent = t('board.shared', '{period} · Same house for everyone', { period: boardKey() });
  renderBoard($('daily-board'), boardKey(), 8, boardWho);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-board-kind], [data-board-who]'); if (!b) return;
  if (b.dataset.boardKind) boardKind = b.dataset.boardKind; else if (gate?.token) boardWho = b.dataset.boardWho; else { toast('Clock in to see your friends\' scores.'); return; }
  sfx('blip'); renderBoards();
});
async function loadStreak() {
  const el = $('streak'); if (!el) return;
  if (!gate?.token) { el.textContent = ''; return; }
  try {
    const r = await fetch(`${httpBase}/api/streak`, { headers: authHeaders() }); if (!r.ok) return;
    const j = await r.json(); myStreak = j;
    el.textContent = j.streak ? `🔥 ${j.streak}-day streak${j.today ? '' : ' · play today\'s contract to keep it'} · best ${j.best}` : j.best ? `Best streak ${j.best} days · play today\'s contract to start a new one` : 'Finish the daily contract to start a streak.';
  } catch {}
}
const markDiff = (el, level) => { for (const b of el.children) b.classList.toggle('on', b.dataset.level === level); };
// which onboarding version this device gets (server setting; A/B assigned once per device), then count the visit
track('game_opened');
function applyTestMode() {
  initTestLog(true, httpBase);
  couch.anyButton = true;
  couch.watch(true);
  for (const id of ['btn-clockin', 'btn-friends', 'btn-rewards', 'btn-record', 'res-guest']) show(id, false);
  show('home-pad-hint', true);
  document.querySelector('#results .res-links')?.classList.add('hidden');
  renderBadge();
  renderCouchSheet();
  syncSettings();
  smRender();
}
const configReady = fetch(httpBase + '/api/config').then(r => r.json()).then(c => {
  testMode = !!c.test;
  if (testMode) applyTestMode();
  const had = stored('sm_variant');
  variant = c.onboarding === 'after-first' ? 'B' : c.onboarding === 'ab' ? (had || (Math.random() < 0.5 ? 'A' : 'B')) : 'A';
  try { localStorage.setItem('sm_variant', variant); } catch {}
  if (variant !== had) track('variant_' + variant.toLowerCase());
}).catch(() => {});
$('btn-join').onclick = () => { const c = parseCode($('join-code').value); if (c) play(() => { track('join_click'); connect(c); }); };

// ---------- live demo game behind the menu ----------
let demoRoom = null, demoConnecting = false;
let energyTipRound = null;
// ---- tap battle: someone tried to steal (or keep) an end of a two-mover lift ----
let myDuel = null;
function renderDuel(s) {
  const d = (s.duels || []).find(x => x.a === myId || x.b === myId);
  myDuel = d ? d.item : null;
  input.mash = myDuel ? duelTap : null; // controller A mashes too
  show('duel', !!d && !(couchRun && couchSplit())); // split screen: each player's battle is on their own pane (couchTick)
  document.body.classList.toggle('duelling', !!d); // one tap target only: the bottom buttons hide during a battle
  $('joyzone').style.pointerEvents = d ? 'none' : ''; // nobody walks in a tap battle; don't let the stick eat taps
  if (!d) return;
  const pa = s.players.find(p => p.id === d.a), pb = s.players.find(p => p.id === d.b);
  const mine = d.a === myId ? d.ca : d.cb, theirs = d.a === myId ? d.cb : d.ca;
  $('duel-t').textContent = Math.ceil(d.t);
  $('duel-na').textContent = `${d.a === myId ? 'You' : pa?.name || '?'} ${Math.round(d.ca)}`;
  $('duel-nb').textContent = `${Math.round(d.cb)} ${d.b === myId ? 'You' : pb?.name || '?'}`;
  $('duel-fill').style.width = `${Math.round(100 * (d.ca + 1) / (d.ca + d.cb + 2))}%`;
  $('duel-btn').textContent = mine > theirs ? 'TAP! 💪' : mine < theirs ? 'TAP!! 😤' : 'TAP!';
}
const duelTap = () => { if (!myDuel || !room) return; room.send('duelTap'); const b = $('duel-btn'); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 60); sfx('blip'); };
document.getElementById('duel-btn').addEventListener('pointerdown', (e) => { e.preventDefault(); duelTap(); });
addEventListener('keydown', (e) => { // action key / Space mash during a battle (and don't count as the normal action)
  if (!myDuel || e.repeat || !input.isAction(e.code, 'action')) return;
  e.preventDefault(); e.stopImmediatePropagation(); duelTap();
}, true);
// iOS Safari ignores user-scalable=no: block pinch-zoom gestures and double-tap zoom explicitly
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
// ...and two-finger spreads, which Safari reports as touchmove, plus a quick second tap (double-tap zoom); one-finger scrolling stays alone
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
{ let lastTap = 0; document.addEventListener('touchend', (e) => { const n = Date.now(); if (n - lastTap < 320 && !e.target.closest?.('input, textarea, select')) e.preventDefault(); lastTap = n; }, { passive: false }); }
// the old address: offer the move to the new one, taking saved progress and the sign-in along (never forced; the old address keeps working)
if (isOldHost(location.hostname) && !sessionStorage.getItem('sm_move_no')) {
  const dest = window.__SM_NEW_ORIGIN || `https://${NEW_HOST}`;
  fetch(dest + '/health', { mode: 'no-cors' }).then(() => { show('move-banner', true); }).catch(() => {}); // only when the new address actually answers
  $('move-go').onclick = async () => {
    let code = '';
    try { if (gate?.token && gate.account) { const r = await fetch(httpBase + '/api/link/create', { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: '{}' }); if (r.ok) code = (await r.json()).code; } } catch {}
    location.href = dest + '/' + moveHash(collectPrefs(localStorage), code);
  };
  $('move-no').onclick = () => { try { sessionStorage.setItem('sm_move_no', '1'); } catch {} show('move-banner', false); };
}
async function startDemo() {
  if (demoRoom || demoConnecting || room) return;
  demoConnecting = true;
  try {
    const d = await client.joinOrCreate('demo');
    if (room) { d.leave(true).catch(() => {}); return; }
    demoRoom = d;
    scene.demoMode = true;
    const demoCache = {};
    d.onMessage('snap', (s) => { mergeItems(s, demoCache); if (!room && s.phase !== 'lobby' && !s.itemsDelta) scene.apply(s, null); });
    d.onMessage('evt', (e) => {
      if (room) return;
      if (e.kind === 'start') scene.resetDrive();
      else if (e.kind === 'crunch') scene.crunchFx();
      else if (e.kind === 'emote') scene.emote(e.id, e.e);
    });
    d.onMessage('chat', () => {});
    d.onLeave(() => { if (demoRoom === d) stopDemo(); });
  } catch { /* the menu still works without the demo */ }
  finally { demoConnecting = false; }
}
function stopDemo() {
  if (scene.demoMode) scene.clearLobbyMover();
  scene.demoMode = false;
  const d = demoRoom; demoRoom = null;
  d?.leave(true).catch(() => {});
  scene.resetDrive();
  if (lockerIsOpen()) refreshLockerPreview();
}

// booking button: same link everywhere, counted per screen
document.addEventListener('click', (e) => { const a = e.target.closest('.book-cta'); if (a) track('book_click_' + (a.dataset.where || 'home')); });

function route() {
  closeLocker({ returnHome: false });
  scene.setLobbyAerialView(false);
  scene.setMenuScreenAngle('home');
  show('joining', false); show('dispatch', false);
  for (const sc of ['home', 'lobby', 'meeting', 'results']) show(sc, false);
  startDemo();
  const r = roomFromUrl();
  if (r && !room && tokenFor(LS, r, { tab: tabId })) { connect(r); return; } // a page reload mid-round: back into the same mover (client/src/rejoin.js)
  show('home');
  // an invite link (?room=): after clocking in (or choosing guest) the menu offers "Join crew"; a full or gone crew says so
  show('invite-offer', !!r && !room); if (r) $('invite-code').textContent = r;
  renderRejoin();
  renderBadge(); renderQuickSummary();
  loadHome();
  track('main_menu_viewed'); track('home_view'); loadSocial();
}

/** connection problems in plain words (never a raw MatchMakeError) */
function friendlyConnectError(msg) {
  if (/removed you/i.test(msg)) return tr('The crew chief removed you from that crew, so you can\'t rejoin it with this code.');
  if (/not found|locked|full|expired/i.test(msg)) return tr('That crew is full or no longer exists. Start a new one!');
  if (/429|too many/i.test(msg)) return tr('Too many tries in a row. Wait a minute, then try again.');
  return tr('Can’t reach the game right now. It may be updating to a new version (about a minute). Check your signal and try again shortly.');
}
/** a banner over the game while the connection is down, with a way out */
function netBox(text, canWait) {
  const el = $('netbox');
  if (!text) { show(el, false); return; }
  $('netbox-text').textContent = text;
  $('netbox').classList.toggle('waiting', !!canWait);
  show(el, true);
}
// pause menu tabs: one page at a time, so the menu fits the screen
document.querySelector('.gm-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-pane]'); if (!b) return;
  for (const t of document.querySelectorAll('.gm-tabs button')) t.classList.toggle('on', t === b);
  for (const p of document.querySelectorAll('.gm-pane')) p.classList.toggle('hidden', p.dataset.pane !== b.dataset.pane);
});
$('netbox-menu').addEventListener('click', () => {
  const r = room; room = null; snap = null; lastPhase = null; reconnecting = false;
  netBox(null);
  clearRejoin(LS);
  r?.leave(true).catch(() => {});
  history.replaceState(null, '', location.pathname);
  for (const s of ['hud', 'controls', 'joyzone', 'chat', 'chat-toggle', 'lobby', 'meeting', 'results', 'duel']) show(s, false);
  route();
});
let serverRestarting = false;

async function connect(roomId, extra = {}) {
  $('home-err').textContent = '';
  closeLocker({ returnHome: false });
  stopDemo();
  show('home', false); closeSheet();
  $('joining-text').textContent = tr(roomId ? 'Joining your crew…' : extra.quick ? 'Finding an open game…' : 'Setting up the house…');
  show('joining'); // loading state until the room answers (attach) or fails (route)
  const who = testMode ? { test: true, name: 'Player 1', botLevel: botLevel() }
    : gate?.token ? { name: gate.name, email: gate.email, token: gate.token }
    : guest ? { guest: guest.guest, token: guest.token, child: guest.child, name: 'New hire' } : null;
  if (!who) { route(); return; }
  if (!testMode && !gate?.token) { try { localStorage.setItem('sm_guest_used', '1'); } catch {} track('guest_match_started'); }
  const opts = { ...who, char: prefChar, suit: prefSuit, ...(prefChar === 'custom' ? customOpts() : {}), ...extra };
  let hadToken = false;
  try {
    // a page reload mid-round rejoins the same mover (the server holds it for 2 minutes)
    const tok = roomId ? tokenFor(LS, roomId, { tab: tabId }) : null;
    if (tok) { hadToken = true; $('joining-text').textContent = tr('Rejoining your crew…'); try { room = await client.reconnect(tok); } catch { room = null; clearRejoin(LS); } }
    if (!room) room = roomId ? await client.joinById(roomId, opts) : opts.quick ? await client.joinOrCreate('move', opts) : await client.create('move', opts);
  } catch (err) {
    room = null;
    const msg = String(err?.message || err);
    if (!testMode && (/gate|sign in/i.test(msg) || err?.code === 401)) { try { localStorage.removeItem('sm_gate'); } catch {} gate = null; guest = null; route(); openSheet('hire'); $('gate-err').textContent = tr('Please clock in again.'); return; }
    history.replaceState(null, '', location.pathname);
    route();
    $('home-err').textContent = hadToken ? tr(rejoinError(msg)) : friendlyConnectError(msg);
    return;
  }
  history.replaceState(null, '', `?room=${room.roomId}`);
  sfx('blip');
  attach(room);
}

function attach(r) {
  show('joining', false);
  room = r;
  myId = r.sessionId;
  blockedPlayerIds.clear();
  clearUnloadBadge();
  scene.setCameraAngle(getPlayerCamAngle(0), myId);
  if (r.reconnection) r.reconnection.maxRetries = Math.max(r.reconnection.maxRetries || 0, 30); // ~2 min of retries, as long as the server holds the mover
  keepRejoin();
  const itemCache = {}; // this connection's items: updates only carry what changed
  r.onMessage('snap', (s) => { if (r !== room) return; mergeItems(s, itemCache); if (s.itemsDelta) return; const ph = snap?.phase; onSnap(s); if (snap?.phase !== ph) keepRejoin(); }); // (a late snapshot from a room we just left: ignore)
  r.onMessage('evt', (e) => { if (r === room) onEvent(e); });
  r.onMessage('chat', onChat);
  // a dropped socket (phones switching apps, a signal blip): the SDK reconnects on its own into the same mover
  r.onDrop(() => { if (room !== r) return; reconnecting = true; netBox(serverRestarting ? '🔧 The game is updating to a new version. Hang on…' : '📡 Connection lost. Reconnecting…', true); });
  r.onReconnect(() => { if (room !== r) return; reconnecting = false; netBox(null); toast('✅ Reconnected!'); keepRejoin(); });
  r.onLeave((code) => { // gone for good: left on purpose, kicked, or reconnecting gave up
    reconnecting = false; netBox(null);
    if (room !== r) return; // we left on purpose (Main menu, Quit): not a disconnect
    const intentional = code === 1000 || code === 4000 || code === 4003;
    const wasLive = LIVE_PHASES.includes(snap?.phase);
    room = null; snap = null; lastPhase = null; couchStop();
    // reconnecting gave up mid-round: keep the token, the home screen offers "Rejoin your crew" while the spot is held
    if (intentional || code === 4003 || code === 4001 || serverRestarting || kickedNote || !wasLive) clearRejoin(LS);
    history.replaceState(null, '', location.pathname);
    for (const s of ['hud', 'controls', 'joyzone', 'chat', 'chat-toggle', 'lobby', 'meeting', 'results']) show(s, false);
    route();
    if (code === 4003 || kickedNote) { $('home-err').textContent = kickedNote || 'The crew chief removed you from the crew.'; kickedNote = null; }
    else if (serverRestarting || code === 4001) $('home-err').textContent = tr('The game just updated to a new version, so that round ended. Give it about a minute, then jump back in!');
    else if (!intentional && !pendingRejoin(LS, { tab: tabId })?.token) $('home-err').textContent = tr('Lost the connection to the crew. Check your signal, then pick a game to jump back in.');
    serverRestarting = false;
  });
}

/** remember this connection for a rejoin (refreshed while the socket is up; `live` while a round is on) */
function keepRejoin() {
  const ws = room?.connection?.transport?.ws;
  if (!room?.reconnectionToken || reconnecting || (ws && ws.readyState !== 1)) return;
  saveRejoin(LS, { roomId: room.roomId, token: room.reconnectionToken, live: LIVE_PHASES.includes(snap?.phase), tab: tabId });
}
setInterval(keepRejoin, HEARTBEAT_MS);
addEventListener('pagehide', keepRejoin);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') keepRejoin(); });

/** home screen: "Rejoin your crew" while the server still holds this player's mover */
let rejoinTimer = 0;
function renderRejoin() {
  clearTimeout(rejoinTimer);
  const p = room ? null : pendingRejoin(LS, { tab: tabId });
  show('rejoin', !!p?.token);
  if (!p) return;
  if (!p.token) { rejoinTimer = setTimeout(renderRejoin, p.waitMs + 50); return; } // another tab may still be playing
  const s = Math.ceil(p.left / 1000);
  $('rejoin-left').textContent = tr(`Your spot is held for ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} more.`);
  rejoinTimer = setTimeout(renderRejoin, 1000);
}
async function rejoinNow() {
  const p = pendingRejoin(LS, { tab: tabId });
  if (!p?.token || room) { renderRejoin(); return; }
  clearTimeout(rejoinTimer); show('rejoin', false);
  $('home-err').textContent = '';
  closeLocker({ returnHome: false });
  stopDemo(); show('home', false); closeSheet();
  $('joining-text').textContent = tr('Rejoining your crew…'); show('joining');
  try { room = await client.reconnect(p.token); } catch (err) {
    room = null;
    const msg = String(err?.message || err), raw = rejoinError(msg), text = tr(raw);
    if (!/signal/.test(raw)) clearRejoin(LS); // the round is over / the spot is gone: don't offer it again
    route(); $('home-err').textContent = text;
    return;
  }
  history.replaceState(null, '', `?room=${room.roomId}`);
  sfx('blip');
  attach(room);
}
$('btn-rejoin').onclick = () => rejoinNow();
$('btn-rejoin-no').onclick = () => { clearRejoin(LS); renderRejoin(); };

setInterval(() => {
  if (!room || !snap) return;
  const ws = room.connection?.transport?.ws; // a dropped socket: stop sending until reconnect/leave handling kicks in
  if (ws && ws.readyState !== 1) return;
  if (menuOpen) { room.send('input', { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0 }); return; }
  const r = input.read(), yaw = scene.camYaw || 0, mine = meNow();
  if (mine?.loadMode && scene.truckYaw && Math.hypot(r.mx, r.mz) > 0.5) { // truck view turned: push the cursor the way it looks on screen
    const big = Math.abs(r.mx) > Math.abs(r.mz), st = scene.gridStepFor(big ? Math.sign(r.mx) : 0, big ? 0 : Math.sign(r.mz));
    room.send('input', { ...r, mx: -st.dgz, mz: st.dgx }); // server: +mz = gx+1, +mx = gz-1
  } else if (yaw && !mine?.loadMode) { // the camera is turned: "up" means away from the camera
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    room.send('input', { ...r, mx: +(r.mx * c + r.mz * sn).toFixed(2), mz: +(-r.mx * sn + r.mz * c).toFixed(2) });
  } else room.send('input', r);
}, 50);

// ---------- couch co-op: up to four controllers on one screen ----------
// Player 1 is this tab's own connection (keyboard works too); players 2–4 are extra connections to the same room, each with
// its own controller. The scene draws one pane per player; the server sees four ordinary movers.
const couch = new Couch({
  onChange: () => {
    renderCouchSheet();
    if (couchRun) couchHudBuild();
  },
  onJoin: (idx, pos) => {
    if (!couchRun) return;
    couchJoinAt = performance.now();
    if (pos === 0) {
      input.padIndex = idx; input.padPaused = false; input.pad.connected = true; input.pollPad();
      couchPanes();
      toast('Player 1 controller joined.');
    } else {
      couchAddLocal(idx);
    }
  },
  onDisconnect: (idx, pos) => {
    if (pos === 0) { input.padPaused = true; toast('Player 1: reconnect controller'); }
    else if (couchRun) {
      const sl = couchRun.slots.find(s => s.padIndex === idx);
      if (sl?.pad) sl.pad.paused = true;
      if (sl) toast(`Player ${sl.slot + 1}: reconnect controller`);
    }
  },
  onRebind: (oldIdx, newIdx, pos) => {
    if (pos === 0) { input.padIndex = newIdx; input.padPaused = false; input.pad.connected = true; input.pollPad(); toast('Player 1 controller reconnected'); }
    else if (couchRun) {
      const sl = couchRun.slots.find(s => s.padIndex === oldIdx);
      if (sl) { sl.padIndex = newIdx; if (sl.pad) { sl.pad.index = newIdx; sl.pad.paused = false; } toast(`Player ${sl.slot + 1} controller reconnected`); }
    }
  },
});
let couchRun = null; // { slots: [{ slot, pad: PadSlot, room, id, padIndex }], prevQ } while a couch crew is on this screen
let couchJoinAt = 0;
const couchCamBtnPrev = new Map();
const ZERO_IN = { mx: 0, mz: 0, hold: false, tapN: 0, dashN: 0, rotN: 0 };
function padMenu() { // Start on a controller: lobby → start the move; results → play again; in a round → pause
  if (performance.now() - couchJoinAt < 400) return;
  if (testMode && sheetOpen === 'couch' && couch.count >= 1 && !couchRun) { startCouch(pendingCouchOpts || {}); return; }
  if (couchRun && snap?.phase === 'lobby') { if (snap.hostId === myId) $('btn-start').click(); return; }
  if (couchRun && snap?.phase === 'results') { $('btn-ready').click(); return; }
  if (!$('hud').classList.contains('hidden')) (menuOpen ? closeGameMenu() : openGameMenu());
}
const couchNameLoad = () => { try { return JSON.parse(localStorage.getItem('sm_couch_names') || '{}') || {}; } catch { return {}; } };
function couchNameSave(slot, name) { try { const n = couchNameLoad(); n[slot] = String(name).slice(0, 16); localStorage.setItem('sm_couch_names', JSON.stringify(n)); } catch {} }
function renderCouchSheet() {
  if (document.activeElement?.classList?.contains('couch-name')) return; // don't redraw under someone who is typing
  if (!$('couch-slots')) return;
  const live = listPads(), byIdx = new Map(live.map(p => [p.index, p]));
  $('couch-slots').innerHTML = Array.from({ length: MAX_LOCAL }, (_, i) => {
    const idx = couch.pads[i], pd = byIdx.get(idx);
    if (idx === undefined) {
      return `<div class="couch-slot empty"><b>P${i + 1}</b><span>${testMode ? 'Press any button on a controller' : 'Press <kbd>Start</kbd> on a controller'}</span></div>`;
    }
    const paused = couch.paused[idx] !== undefined;
    const statusText = pd ? pd.label : paused ? 'Reconnect controller' : 'Controller unplugged';
    const labelHtml = testMode
      ? `<small class="couch-who">Player ${i + 1}${paused ? ' (reconnect controller)' : ''}</small>`
      : (i ? `<input class="couch-name" data-slot="${i}" maxlength="16" placeholder="Player ${i + 1} name" value="${esc(couchNameLoad()[i] || '')}" aria-label="Name for player ${i + 1}" />` : `<small class="couch-who">${esc(gate?.name || 'Player 1')} (you)</small>`);
    return `<div class="couch-slot on"><b>P${i + 1}</b><span>${esc(statusText)}${labelHtml}</span><button data-leave="${idx}" aria-label="Remove player ${i + 1}">✕</button></div>`;
  }).join('');
  const free = live.filter(p => !couch.pads.includes(p.index));
  $('couch-list').innerHTML = free.map(p => `<li><span>${esc(p.label)}</span><button data-join="${p.index}">Join</button></li>`).join('');
  const ok = !couchRun;
  $('couch-play').disabled = !ok;
  $('couch-play').textContent = couch.count >= 1
    ? `Start couch crew · ${couch.count} player${couch.count > 1 ? 's' : ''}`
    : 'Enter couch lobby';
}
function couchScan() {
  const f = listPads(), out = $('couch-found');
  out.textContent = f.length
    ? `Found ${f.length} controller${f.length > 1 ? 's' : ''}: ${f.map(p => padLabel(p.id)).join(', ')}. Press ${testMode ? 'any button' : 'Start'} on each one to join.`
    : 'No controllers found yet. Plug one in, or pair it over Bluetooth, then press any button on it and scan again (a browser only sees a controller after a button press).';
  renderCouchSheet();
}
$('couch-scan').onclick = () => { $('couch-found').textContent = 'Scanning…'; setTimeout(couchScan, 250); track('couch_scan'); };
$('couch-slots').addEventListener('input', (e) => { const i = e.target.closest?.('.couch-name'); if (i) couchNameSave(Number(i.dataset.slot), i.value.trim()); });
$('couch-slots').addEventListener('click', (e) => { const b = e.target.closest('[data-leave]'); if (b) couch.leave(Number(b.dataset.leave)); });
$('couch-list').addEventListener('click', (e) => { const b = e.target.closest('[data-join]'); if (b && !couch.join(Number(b.dataset.join))) $('couch-err').textContent = tr('The couch is full (four players).'); });
$('couch-play').onclick = () => {
  const opts = pendingCouchOpts || {};
  if (testMode) {
    startCouch(opts);
    return;
  }
  launchCouchLobby(opts);
};
async function startCouch(extraOpts = {}) {
  if (couchRun) return;
  track('couch_start'); if ($('couch-err')) $('couch-err').textContent = '';
  pendingCouchOpts = null;
  if (couch.count === 0) {
    const ap = activePad();
    if (ap) couch.join(ap.index);
  }
  couchRun = { slots: [], prevQ: scene.quality || 'auto' };
  if (couch.pads[0] !== undefined) {
    input.padIndex = couch.pads[0]; input.padPaused = false; input.pad.connected = true; input.pollPad(); // player 1's controller drives the main player
  }
  closeSheet(); couch.watch(true);
  await connect(null, { crew: 4, ...extraOpts });
  if (!room) { couchStop(); return; }
  for (let i = 1; i < couch.count; i++) await couchAddLocal(couch.pads[i]);
  couchPanes();
}
async function couchAddLocal(padIndex) {
  const run = couchRun; if (!run || !room || run.slots.length >= MAX_LOCAL - 1 || run.slots.some(s => s.padIndex === padIndex) || padIndex === couch.pads[0]) return;
  const slot = [1, 2, 3].find(n => !run.slots.some(s => s.slot === n)); if (!slot) return;
  const entry = { slot, padIndex, room: null, id: null, pad: null };
  run.slots.push(entry); // reserve the seat while joining
  try {
    const joinOpts = testMode
      ? { test: true, local: slot, suit: prefSuit }
      : gate?.token
        ? { name: couchNameLoad()[slot] || `${(gate.name || 'Mover').slice(0, 10)} ${slot + 1}`, email: gate.email, token: gate.token, local: slot, suit: prefSuit }
        : guest
          ? { name: couchNameLoad()[slot] || `Mover ${slot + 1}`, guest: guest.guest, token: guest.token, child: guest.child, local: slot, suit: prefSuit }
          : { name: couchNameLoad()[slot] || `Mover ${slot + 1}`, local: slot, suit: prefSuit };
    const r = await client.joinById(room.roomId, joinOpts);
    if (couchRun !== run) { r.leave(true).catch(() => {}); return; }
    const say = (t) => () => r.send(t);
    entry.room = r; entry.id = r.sessionId;
    scene.setCameraAngle(getPlayerCamAngle(slot), entry.id);
    entry.pad = new PadSlot(padIndex, {
      onHelp: say('help'), onCallout: say('callout'), onSab: say('sab'),
      onMenu: () => { if (snap?.phase !== 'lobby') padMenu(); },
      onLog: (kind, key, v) => { if (testMode) logInput(slot + 1, kind, key, v); },
    });
    r.onMessage('*', () => {}); // only the main connection draws the world
    r.onLeave(() => { if (couchRun !== run) return; run.slots = run.slots.filter(x => x !== entry); couch.leave(padIndex); toast(`Player ${slot + 1} left the couch crew`); couchPanes(); });
    couchPanes(); track('couch_player_joined');
  } catch (err) {
    run.slots = run.slots.filter(x => x !== entry); couch.leave(padIndex);
    toast(`Couldn't add player ${slot + 1}: ${friendlyConnectError(String(err?.message || err))}`);
  }
}
const couchSplit = () => ['countdown', 'playing', 'meeting', 'driveoff'].includes(snap?.phase);
function couchCameraAngles() {
  const map = {};
  if (myId) map[myId] = getPlayerCamAngle(0);
  for (const sl of couchRun?.slots || []) {
    if (sl.id) map[sl.id] = getPlayerCamAngle(sl.slot);
  }
  return map;
}
function couchPanes() {
  if (!couchRun) return;
  const ids = [myId, ...couchRun.slots.filter(s => s.id).map(s => s.id)];
  const split = couchSplit(); // in the lobby and on the results everyone shares one full screen; it only splits while the round is live
  const cameraAngles = couchCameraAngles();
  scene.setPanes(split ? ids : [], { cameraAngles });
  if (split && ids.length >= 3) scene.setQuality('low'); else if (scene.quality === 'low' && couchRun.prevQ !== 'low') scene.setQuality(couchRun.prevQ); // 3–4 panes: lighter drawing to keep it smooth
  couchHudBuild();
}
function couchStop() {
  const run = couchRun; if (!run) return;
  couchRun = null;
  for (const s of run.slots) s.room?.leave(true).catch(() => {});
  scene.setPanes([]); input.padIndex = undefined;
  if (scene.quality !== run.prevQ) scene.setQuality(run.prevQ);
  if (testMode && !couch.anyButton) couch.anyButton = true;
  if (sheetOpen !== 'couch' && !testMode) couch.watch(false);
  input.padPaused = false;
  show('couch-hud', false); $('couch-hud').innerHTML = ''; document.body.classList.remove('couch', 'couch-meet');
}
function couchPadFor(i) { // the controller index that drives pane i (pane 0 = player 1)
  const live = couchRun.slots.filter(sl => sl.id);
  return i === 0 ? couch.pads[0] : live[i - 1]?.padIndex;
}
/** "A Grab/Drop · B Dash · …" for this player's own controller (PlayStation pads show ✕ ○ □ △) */
function couchHelpHtml(i) {
  const idx = couchPadFor(i), id = navigator.getGamepads?.()[idx]?.id || '';
  const map = currentPadMap();
  const rows = [['L stick', 'Move'], [map.action, 'Grab / drop'], [map.dash, 'Dash'], [map.rotate, 'Rotate'], [map.flip, 'Flip'], [map.help, 'Help'], [map.callout, 'Call out'], [map.sabotage, 'Sabotage']];
  return rows.filter(([b]) => b !== null && b !== undefined).map(([b, label]) => `<span><kbd>${typeof b === 'number' ? padButtonName(b, id) : b}</kbd>${label}</span>`).join('');
}
function couchHudBuild() {
  const el = $('couch-hud'); if (!couchRun) return;
  const n = 1 + couchRun.slots.filter(s => s.id).length;
  el.className = `couch-${paneLayout(n)}${n === 3 ? ' couch-three' : ''}`;
  el.innerHTML = Array.from({ length: n }, (_, i) =>
    `<div class="cp cp${i}"><span class="cp-stats"></span><span class="cp-tag"><i class="cp-dot"></i><b>P${i + 1}</b><em></em></span><span class="cp-bar"><i></i></span><span class="cp-msg"></span><div class="cp-duel hidden"><b></b><div class="dl-bar"><span></span><i></i><span></span></div><strong>TAP A!</strong></div><div class="cp-help">${couchHelpHtml(i)}</div></div>`).join('');
  show('couch-hud', couchSplit()); document.body.classList.add('couch');
  if (snap?.phase === 'meeting') renderCouchMeeting(snap);
}

// ---------- couch co-op: every player votes on their own pane ----------
const couchMeet = { cur: [], pick: [], prev: [] };
function couchMeetIds() { return [myId, ...couchRun.slots.filter(sl => sl.id).map(sl => sl.id)]; }
function couchCands(s) { return [...s.players.filter(p => !p.spectator).map(p => ({ id: p.id, name: p.name, out: !!p.out })), { id: 'skip', name: 'Skip' }]; }
function couchMeetSend(i) {
  const target = couchMeet.pick[i]; if (!target || !room) return;
  const conn = i === 0 ? room : couchRun.slots.filter(sl => sl.id)[i - 1]?.room;
  if (conn) { conn.send('vote', { target }); sfx('tick'); }
}
function couchMeetPick(i, id) { couchMeet.pick[i] = couchMeet.pick[i] === id ? null : id; sfx('blip'); if (snap) renderCouchMeeting(snap); }
function renderCouchMeeting(s) {
  if (!couchRun || !s.meeting) return;
  const m = s.meeting, ids = couchMeetIds(), cands = couchCands(s);
  document.querySelectorAll('#couch-hud .cp:not(.cp-empty)').forEach((pane, i) => {
    let cv = pane.querySelector('.cv');
    if (!cv) {
      cv = document.createElement('div'); cv.className = 'cv'; pane.append(cv);
      cv.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b && !b.classList.contains('off')) { couchMeet.cur[i] = cands.findIndex(c => c.id === b.dataset.pick); couchMeetPick(i, b.dataset.pick); } });
      cv.addEventListener('dblclick', () => couchMeetSend(i));
    }
    const me = s.players.find(p => p.id === ids[i]), locked = m.voted.includes(ids[i]), canVote = !!me && !me.out && !me.spectator && !locked;
    couchMeet.cur[i] = Math.min(Math.max(couchMeet.cur[i] ?? 0, 0), cands.length - 1);
    const key = JSON.stringify([i, m.voted, couchMeet.cur[i], couchMeet.pick[i], canVote, cands.map(c => c.id + c.out)]);
    if (cv.dataset.key === key) return; cv.dataset.key = key;
    const pid = navigator.getGamepads?.()[couchPadFor(i)]?.id || '';
    const pick = couchMeet.pick[i], name = cands.find(c => c.id === pick)?.name;
    cv.innerHTML = `<div class="cv-h">P${i + 1} · ${esc(s.sab || s.game === 'sabotage' ? 'Who is the saboteur?' : 'Who broke it?')}</div>`
      + `<ul>${cands.map((c, k) => `<li class="${k === couchMeet.cur[i] && canVote ? 'cur' : ''} ${pick === c.id ? 'picked' : ''} ${c.out || !canVote ? 'off' : ''}" data-pick="${c.id}"><b>${esc(c.name)}${c.id === ids[i] ? ' (you)' : ''}</b><span>${pick === c.id ? (locked ? 'Your vote' : 'Picked') : m.voted.includes(c.id) ? 'Has voted' : c.out ? 'off the truck' : ''}</span></li>`).join('')}</ul>`
      + `<div class="cv-f">${locked ? `Voted${name ? ` ${esc(name)}` : ''}. Waiting for the crew` : !canVote ? 'You can’t vote' : `<span><kbd>D-pad</kbd>Choose</span><span><kbd>${padButtonName(0, pid)}</kbd>Pick</span><span><kbd>${padButtonName(2, pid)}</kbd>${pick ? `Vote ${esc(name || '')}` : 'Vote'}</span>`}</div>`;
  });
}
/** each controller drives its own vote list: D-pad / stick moves, A picks, X submits */
function couchMeetTick() {
  if (!couchRun || snap?.phase !== 'meeting' || !snap.meeting) return;
  const ids = couchMeetIds(), cands = couchCands(snap), pads = navigator.getGamepads?.() || [];
  ids.forEach((pid, i) => {
    const gp = pads[couchPadFor(i)]; if (!gp) return;
    const st = sample(gp), prev = couchMeet.prev[i] || {};
    const now = { up: !!st.btn(12) || (st.axes[1] || 0) < -0.6, down: !!st.btn(13) || (st.axes[1] || 0) > 0.6, left: !!st.btn(14) || (st.axes[0] || 0) < -0.6, right: !!st.btn(15) || (st.axes[0] || 0) > 0.6, a: !!st.btn(0), x: !!st.btn(2) };
    couchMeet.prev[i] = now;
    const me = snap.players.find(p => p.id === pid), locked = snap.meeting.voted.includes(pid);
    if (!me || me.out || me.spectator || locked) return;
    let moved = false;
    for (const [dir, step] of [['left', -1], ['right', 1], ['up', -2], ['down', 2]]) // the list is two columns
      if (now[dir] && !prev[dir]) { couchMeet.cur[i] = (couchMeet.cur[i] + step + cands.length) % cands.length; moved = true; }
    if (moved) { sfx('blip'); renderCouchMeeting(snap); }
    if (now.a && !prev.a) { const c = cands[couchMeet.cur[i]]; if (c && !c.out) couchMeetPick(i, c.id); }
    if (now.x && !prev.x) couchMeetSend(i);
  });
}
const couchRatePrev = new Map();
function couchRateTick() {
  if (!testMode || !couchRun || snap?.phase !== 'results' || $('res-ratings')?.classList.contains('hidden')) return;
  const pads = navigator.getGamepads?.() || [];
  for (const sl of couchRun.slots) {
    const row = document.querySelector(`.test-rate[data-rate-row="${sl.slot + 1}"]`);
    const gp = pads[sl.padIndex];
    if (!row || !gp) continue;
    const st = sample(gp), prev = couchRatePrev.get(sl.slot) || {};
    const now = { left: !!st.btn(14) || (st.axes[0] || 0) < -0.6, right: !!st.btn(15) || (st.axes[0] || 0) > 0.6, a: !!st.btn(0) };
    couchRatePrev.set(sl.slot, now);
    const btns = [...row.querySelectorAll('button')];
    let idx = Math.max(0, btns.findIndex(b => b.getAttribute('aria-pressed') === 'true'));
    if (now.left && !prev.left) idx = (idx + btns.length - 1) % btns.length;
    if (now.right && !prev.right) idx = (idx + 1) % btns.length;
    if ((now.left && !prev.left) || (now.right && !prev.right) || (now.a && !prev.a)) btns[idx]?.click();
  }
}
let couchHudAt = 0;
function couchTick(dt, now) {
  const run = couchRun; if (!run) return;
  couchMeetTick();
  couchRateTick();
  const duelOf = (id) => (snap?.duels || []).some(d => d.a === id || d.b === id);
  const padsNow = navigator.getGamepads?.() || [];
  if (snap?.phase === 'playing' && !menuOpen && couch.pads[0] !== undefined) {
    const g0 = padsNow[couch.pads[0]];
    const r3 = !!(g0 && sample(g0)?.btn(11));
    if (r3 && !couchCamBtnPrev.get(0)) toggleCamAngle(0);
    couchCamBtnPrev.set(0, r3);
  }
  run.slots.forEach((sl, i) => {
    if (!sl.pad) return;
    sl.pad.enabled = !menuOpen && snap?.phase !== 'meeting' && snap?.phase !== 'lobby';
    sl.pad.mash = duelOf(sl.id) ? () => sl.room.send('duelTap') : null; // A mashes in a tap battle
    sl.pad.poll();
    if (snap?.phase === 'playing' && !menuOpen) {
      const gp = padsNow[sl.padIndex];
      const r3 = !!(gp && sample(gp)?.btn(11));
      if (r3 && !couchCamBtnPrev.get(sl.slot)) toggleCamAngle(sl.slot, sl.id);
      couchCamBtnPrev.set(sl.slot, r3);
    }
    const pa = scene.panes?.[i + 1];
    if (pa && sl.pad.cam && snap?.phase === 'playing' && !menuOpen) { // right stick turns that player's camera
      if (snap.players.find(p => p.id === sl.id)?.loadMode) pa.tyaw = ((pa.tyaw || 0) - sl.pad.cam * dt * 2.4) % (Math.PI * 2);
      else pa.yaw = ((pa.yaw || 0) - sl.pad.cam * dt * 2.4) % (Math.PI * 2);
    }
  });
  if (now - couchHudAt < 100 || !snap) return; couchHudAt = now;
  const ids = [myId, ...run.slots.filter(s => s.id).map(s => s.id)];
  document.querySelectorAll('#couch-hud .cp:not(.cp-empty)').forEach((el, i) => {
    const p = snap.players.find(x => x.id === ids[i]); if (!p) return;
    const it = p.carry && snap.items.find(x => x.id === p.carry);
    const d = (snap.duels || []).find(x => x.a === p.id || x.b === p.id), dl = el.querySelector('.cp-duel');
    dl.classList.toggle('hidden', !d);
    if (d) {
      const mine = d.a === p.id ? d.ca : d.cb, theirs = d.a === p.id ? d.cb : d.ca;
      const them = snap.players.find(x => x.id === (d.a === p.id ? d.b : d.a));
      const [na, nb] = dl.querySelectorAll('span');
      dl.querySelector('b').textContent = `${t('tap_battle', 'Tap battle ·')} ${Math.ceil(d.t)} s`;
      na.textContent = `You ${Math.round(mine)}`; nb.textContent = `${Math.round(theirs)} ${them?.name || '?'}`;
      dl.querySelector('i').style.width = `${Math.round(100 * (mine + 1) / (mine + theirs + 2))}%`;
    }
    const msg = p.task?.kind === 'pack' ? `📦 Packing ${Math.round((p.task.p || 0) * 100)}%` : p.out ? '🚑 Off the truck' : p.downed ? `Downed (${Math.round((p.reviveProg || 0) * 100)}%)` : p.loadMode ? '🚚 Loading the truck' : it ? `📦 ${ITEM_TYPES[it.type]?.label || 'Carrying'}` : p.dolly ? '🛒 On a dolly' : '';
    const st = el.querySelector('.cp-stats'), stTxt = snap.game === 'sabotage' ? `${p.score} pts` : `${p.score} pts · Strikes ${p.strikes}/2`;
    if (st && st.textContent !== stTxt) st.textContent = stTxt;
    const nm = el.querySelector('em'), bar = el.querySelector('.cp-bar i'), mg = el.querySelector('.cp-msg');
    if (nm.textContent !== p.name) nm.textContent = p.name;
    const w = `${Math.round((p.energy ?? 1) * 100)}%`; if (bar.style.width !== w) bar.style.width = w;
    if (mg.textContent !== msg) mg.textContent = msg;
    el.classList.toggle('tired', (p.energy ?? 1) < 0.25);
  });
}
setInterval(() => { // the extra players' movement, at the same rate as the main player's
  const run = couchRun; if (!run || !room || !snap) return;
  run.slots.forEach((sl, i) => {
    if (!sl.pad || !sl.room) return;
    const ws = sl.room.connection?.transport?.ws; if (ws && ws.readyState !== 1) return;
    if (menuOpen) { sl.room.send('input', ZERO_IN); return; }
    const r = sl.pad.read(), yaw = scene.panes?.[i + 1]?.yaw || 0, mine = snap.players.find(p => p.id === sl.id);
    if (yaw && !mine?.loadMode) { const c = Math.cos(yaw), sn = Math.sin(yaw); sl.room.send('input', { ...r, mx: +(r.mx * c + r.mz * sn).toFixed(2), mz: +(-r.mx * sn + r.mz * c).toFixed(2) }); }
    else sl.room.send('input', r);
  });
}, 50);

// ---------- snapshots ----------
const feel = new Feel();
/** sound and effects for what just happened in the world (positional: far things are quieter and panned) */
const feelStats = {};
function playFeel(e, s, me) {
  feelStats[e.k] = (feelStats[e.k] || 0) + 1;
  const m = mixFor(e, me); if (m.vol < 0.08) return;
  const o = { vol: m.vol * (e.k === 'step' ? 0.5 : 1), pan: m.pan, n: e.n };
  const heavy = !!ITEM_TYPES[e.type]?.heavy || !!ITEM_TYPES[e.type]?.teamCarry;
  switch (e.k) {
    case 'pickup': sfx('pickup', o); break;
    case 'drop': sfx(heavy ? 'thud' : 'drop', o); { const at = scene.project({ x: e.x, z: e.z }); scene.fxAt = at; scene.dropFx(at.x, 0.15, at.z); scene.fxAt = null; } if (e.id) scene.popItem(e.id); if (heavy) { scene.scuff(e.x, e.z, 0.8); if (e.mine) scene.shake(0.16, 0.12); } break;
    case 'load': sfx('load', o); if (e.id) scene.popItem(e.id); if (e.mine) buzz(18); break;
    case 'wrap': sfx('wrap', o); break;
    case 'dash': sfx('dash', o); scene.scuff(e.x, e.z, 0.6); if (e.mine) scene.kick(5); break;
    case 'hurt': sfx('hurt', o); if (e.mine) { scene.shake(0.25, 0.3); buzz(80); $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 90); } break;
    case 'tired': if (e.mine) sfx('tired'); break;
    case 'dolly': sfx('dolly', o); break;
    case 'duel': sfx('duel', o); break;
    case 'step': sfx('step', o); break;
    case 'count': sfx('count'); break;
    case 'warn': sfx('warn'); toast('⏱ 30 seconds left!'); break;
    case 'tick': sfx('clock', o); pulse($('hud-timer')); break;
    default: break;
  }
}
/** restart a one-shot CSS pulse on an element */
function pulse(el, cls = 'pulse') { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
const replay = new RoundReplay();
let replayTimer = null;
const stopReplay = () => {
  clearInterval(replayTimer);
  replayTimer = null;
  $('replay-play').textContent = t('replay.play', 'Play');
};
function paintReplay() {
  const frame = replay.draw($('replay-map'), Number($('replay-seek').value), myId);
  if (!frame) return;
  $('replay-time').textContent = `${Math.floor(frame.at / 60)}:${String(frame.at % 60).padStart(2, '0')}`;
  $('replay-highlight').textContent = t('replay.score', '{loaded} loaded · {score} points', {
    loaded: frame.mover?.loaded || 0, score: frame.mover?.score || 0,
  });
}
$('replay-seek').oninput = paintReplay;
$('res-replay').ontoggle = () => { if ($('res-replay').open && snap?.phase === 'results') paintReplay(); else stopReplay(); };
$('replay-play').onclick = () => {
  if (replayTimer !== null) return stopReplay();
  const seek = $('replay-seek');
  if (Number(seek.value) >= Number(seek.max)) seek.value = '0';
  paintReplay();
  $('replay-play').textContent = t('replay.pause', 'Pause');
  replayTimer = setInterval(() => {
    if (snap?.phase !== 'results') return stopReplay();
    seek.stepUp();
    paintReplay();
    if (seek.value === seek.max) stopReplay();
  }, 300);
};
function onSnap(s) {
  snap = s;
  if (testMode) setTestLogMode(s.game === 'sabotage' ? 'sabotage' : s.mode);
  scene.apply(s, myId);
  replay.capture(s, scene.level, myId, performance.now());
  const me = s.players.find(p => p.id === myId);
  try { for (const e of feel.update(s, myId)) playFeel(e, s, me); } catch (err) { console.error('feel', err.message); }
  if (s.phase !== lastPhase) onPhase(s.phase, lastPhase);
  lastPhase = s.phase;
  musicMood(s.phase === 'meeting' ? 'tense' : s.phase === 'playing' && s.mode !== 'load' && s.timeLeft <= 20 && !s.level?.tutorial ? 'rush' : 'calm');
  if (s.phase === 'lobby' || s.phase === 'playing' || s.phase === 'meeting') renderQuickChat(s);
  if (s.phase === 'lobby') renderLobby(s, me);
  renderDispatch(s);
  if (s.phase === 'playing' || s.phase === 'meeting' || s.phase === 'countdown' || s.phase === 'driveoff') renderHud(s, me);
  if (s.phase === 'countdown') { const h = `${s.countdown}<small>${esc(s.level?.name || '')}</small>`; if ($('countdown').innerHTML !== h) { $('countdown').innerHTML = h; pulse($('countdown'), 'beat'); } }
  if (s.phase === 'meeting') renderMeeting(s, me);
  if (s.phase === 'results' && s.level?.tutorial) renderTrainingDone(s);
  else if (s.phase === 'results') renderResults(s, me);
}

// ---------- Quick Play dispatch: honest matchmaking (who's real, who's AI, when it starts) ----------
const DISPATCH_LINES = ['Finding available movers…', 'Locating your next contract…', 'Convincing the crew to show up…', 'Preparing questionable moving equipment…', 'Warming up the hand truck…'];
let dispatchHidden = false;
function renderDispatch(s) {
  const on = !!s.quick && s.phase === 'lobby' && !dispatchHidden;
  show('dispatch', on); if (!on) return;
  const movers = s.players.filter(p => !p.spectator), humans = movers.filter(p => !p.bot).length, ai = movers.length - humans;
  setText('dispatch-title', DISPATCH_LINES[Math.floor(Date.now() / 2600) % DISPATCH_LINES.length]);
  const contractId = s.game === 'sabotage' ? 'sabotage' : s.mode === 'load' ? 'full' : 'standard';
  const contract = CONTRACTS().find(c => c.id === contractId);
  setText('dispatch-job', t('qp.contract', '{job} · {level} AI', {
    job: jobText(contract, 'name'), level: diffName(s.difficulty),
  }));
  setText('dispatch-crew', `Crew: ${humans} mover${humans === 1 ? '' : 's'}${ai ? ` + ${ai} AI` : ''} of ${s.crewSize || 4}`); // (setText translates it)
  setText('dispatch-count', s.autoStart ? `Leaving in ${s.autoStart} s · open seats go to AI movers (marked AI)` : 'Waiting for the crew chief…');
  show('dispatch-ai', s.hostId === myId);
}
$('dispatch-ai').onclick = () => { track('matchmaking_ai_fallback'); room?.send('start'); sfx('stamp'); };
$('dispatch-cancel').onclick = () => { track('matchmaking_cancelled'); show('dispatch', false); leaveToMenu(false); };

const lobbyTabs = [...document.querySelectorAll('[data-lobby-tab]')];
/** the bird's-eye camera belongs to Game > House; everywhere else in the lobby the stage shows your mover */
const aerialForTab = () => scene.setLobbyAerialView(!!document.querySelector('#lb-panel-job:not([hidden]) [data-ui-tab="house"][aria-pressed="true"]'));
function selectLobbyTab(tab = null) {
  $('lobby-options').hidden = !tab;
  $('lobby').classList.toggle('lobby-chat-open', tab?.dataset.lobbyTab === 'chat');
  document.body.classList.toggle('lb-chat', tab?.dataset.lobbyTab === 'chat');
  for (const button of lobbyTabs) {
    const selected = button === tab;
    button.setAttribute('aria-expanded', String(selected));
    $(button.getAttribute('aria-controls')).hidden = !selected;
  }
  aerialForTab();
  if (tab?.dataset?.lobbyTab === 'crew') renderCrewSafety(snap);
}
lobbyTabs.forEach(tab => {
  tab.onclick = () => selectLobbyTab(tab); // the lobby drawer always shows one pane, like the Lobby kit
});
function closeLobbyOptions() {
  const open = lobbyTabs.find(tab => tab.getAttribute('aria-expanded') === 'true');
  if (!open || $('lobby').classList.contains('hidden')) return false;
  selectLobbyTab();
  open.focus();
  return true;
}
document.addEventListener('click', event => {
  const button = event.target.closest('.crew-ui-tabs button[data-ui-tab]');
  if (!button || button.getAttribute('aria-pressed') === 'true') return;
  const nav = button.parentElement;
  for (const tab of nav.children) tab.setAttribute('aria-pressed', String(tab === button));
  for (const section of nav.parentElement.querySelectorAll(':scope > [data-ui-section]')) {
    const audioOverview = button.dataset.uiTab === 'audio' && section.dataset.uiSection === 'graphics';
    section.hidden = section.dataset.uiSection !== button.dataset.uiTab && !audioOverview;
  }
  if (nav.closest('#lb-panel-job')) aerialForTab();
  if (nav.classList.contains('locker-tabs')) {
    lockerPane.scrollTop = 0;
    renderLocker();
  }
  sfx('blip');
});
$('crew-overview-invite').onclick = () => $('btn-copy').click();
$('confirm-setup').onclick = () => { toast(t('lobby.confirmed', 'Setup confirmed')); sfx('blip'); };
$('lobby-options-close').onclick = closeLobbyOptions;
addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.defaultPrevented && closeLobbyOptions()) event.preventDefault();
});

function onPhase(phase, prev) {
  if (couchRun) { document.body.classList.toggle('couch-meet', phase === 'meeting'); if (phase === 'meeting') { couchMeet.cur = []; couchMeet.pick = []; couchMeet.prev = []; } couchPanes(); } // couch crews share one full-screen lobby; the screen only splits once the round starts
  if (phase === 'countdown' || phase === 'lobby') {
    stopReplay();
    replay.reset();
    $('res-replay').open = false;
    $('replay-seek').value = '0';
  }
  if (phase === 'countdown' || phase === 'playing') show('res-reward', false);
  if (phase !== 'lobby') scene.setLobbyAerialView(false);
  if (phase !== 'playing') clearUnloadBadge();
  const playing = phase === 'playing' || phase === 'meeting' || phase === 'countdown' || phase === 'driveoff';
  show('countdown', phase === 'countdown');
  if (phase !== 'driveoff') show('drive', false);
  if (phase !== 'playing') show('coach', false);
  if (phase === 'lobby' || phase === 'countdown') scene.resetDrive();
  show('lobby', phase === 'lobby');
  if (couchRun) show('couch-hud', phase !== 'lobby');
  show('hud', playing);
  show('controls', playing && isTouch);
  show('joyzone', playing && isTouch);
  show('meeting', phase === 'meeting');
  show('results', phase === 'results' && !snap?.level?.tutorial);
  show('train-done', phase === 'results' && !!snap?.level?.tutorial);
  const chatty = phase === 'lobby' || phase === 'playing' || phase === 'meeting';
  show('chat', chatty);
  show('chat-toggle', chatty && isTouch);
  $('chat').classList.toggle('collapsed', chatty && (isTouch || phase === 'playing')); // phones & gameplay: collapsed until toggled
  input.enabled = phase !== 'meeting' && !menuOpen;
  if (!['playing', 'countdown', 'meeting', 'driveoff'].includes(phase)) closeGameMenu();
  if (phase === 'meeting') { myVote = null; sfx('alarm'); }
  if (phase === 'lobby') {
    lobbyPicks.clear();
    lobbyPadButtons.clear();
    selectLobbyTab($(snap?.hostId === myId ? 'lb-tab-job' : 'lb-tab-crew'));
    scene.setMenuScreenAngle('lobby');
    $('lobby-tip').textContent = couchRun ? 'Couch crew: press Start on paired controllers to join (up to 4). LB / RB picks your mover. Player 1 sets up and starts.' : TIPS[Math.floor(Math.random() * TIPS.length)];
  }
  if (phase === 'countdown') {
    $('toasts').innerHTML = '';
    const lv = snap?.level;
    if (lv) toast(`🏠 Today's job: ${lv.name} · ${lv.rooms} rooms · ${Math.round(lv.yard)} m from the truck`);
    toast(TIPS[Math.floor(Math.random() * TIPS.length)]);
    sfx('blip');
  }
}

// ---------- lobby ----------
/** Lobby choices as ◀ value ▶ steppers. The original buttons stay (hidden) and keep doing the work: an arrow clicks the
 *  next or previous button that's allowed, so every rule about who can change what still applies. */
// Simple / Advanced setup: the job's basics up front (mode, length, AI skill, new house); every other knob behind "Advanced"
let setupLevel = (() => { try { return localStorage.getItem('sm_setup') === 'adv' ? 'adv' : 'simple'; } catch { return 'simple'; } })();
function applySetupLevel() {
  $('lobby').classList.toggle('lobby-simple', setupLevel === 'simple');
  for (const b of $('setup-level').children) b.classList.toggle('on', b.dataset.setup === setupLevel);
  setText('setup-desc', setupLevel === 'simple' ? 'just the basics' : 'every setting');
}
$('setup-level').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  setupLevel = b.dataset.setup === 'adv' ? 'adv' : 'simple'; try { localStorage.setItem('sm_setup', setupLevel); } catch {}
  sfx('blip'); applySetupLevel();
});
applySetupLevel();
const STEPPED = ['games', 'modes', 'teams', 'crew', 'floors', 'twists', 'lobby-diff'];
function stepperize() {
  for (const id of STEPPED) {
    const g = $(id); if (!g || g.dataset.stepper) continue;
    g.dataset.stepper = '1'; g.classList.add('stepped');
    const st = document.createElement('div');
    st.className = 'stepper'; st.dataset.for = id;
    st.innerHTML = `<button type="button" class="st-prev" aria-label="Previous">‹</button><span class="st-val" aria-live="polite"></span><button type="button" class="st-next" aria-label="Next">›</button>`;
    g.after(st);
    st.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || b.disabled) return;
      const all = [...g.querySelectorAll('button')], cur = all.findIndex(x => x.classList.contains('on')), dir = b.classList.contains('st-next') ? 1 : -1;
      for (let k = 1; k <= all.length; k++) { const n = all[(cur + dir * k + all.length * 2) % all.length]; if (!n.disabled) { n.click(); break; } }
    });
  }
  for (const st of document.querySelectorAll('.stepper')) {
    const g = $(st.dataset.for), all = [...g.querySelectorAll('button')], on = all.find(x => x.classList.contains('on'));
    st.querySelector('.st-val').textContent = on ? on.textContent : '—';
    const can = all.filter(x => !x.disabled).length > (on && !on.disabled ? 1 : 0);
    for (const a of st.querySelectorAll('button')) a.disabled = !can;
    st.classList.toggle('locked', !can);
  }
}

function renderLobby(s, me) {
  renderLobbyMover(s, me);
  setText('setup-rules-copy', s.game === 'sabotage'
    ? t('job.sabotage.rule', 'Pack the house as a crew while a saboteur disrupts the move.')
    : s.mode === 'load'
      ? t('job.full.rule', 'Pack the whole house into the truck. No clock.')
      : t('job.standard.rule', 'Load more of the house than your crewmates before time runs out.'));

  $('lobby-code').textContent = room.roomId;
  $('lobby').classList.toggle('ranked-lobby', !!s.ranked);
  show('lobby-pad-help', !!couchRun);
  show('lb-ranked-rules', !!s.ranked);
  if (s.ranked) {
    const contract = CONTRACTS().find(entry => entry.id === s.ranked);
    setText('lb-ranked-title', jobText(contract, 'name'));
    setText('lb-ranked-body', jobText(contract, 'rule'));
  }
  $('quick-note').textContent = s.ranked
    ? t('ranked.rule', 'Solo · Hard AI · Best attempt counts')
    : tr(s.quick && s.autoStart ? `⚡ Quick Play: starting in ${s.autoStart}s. Friends who join take an AI's seat.` : s.daily ? `📅 Daily House ${s.daily}: best score today goes on the leaderboard.` : '');
  const link = inviteLink(publicOrigin(), location.pathname, room.roomId, refTag); // the ref says which invite brought a new mover (anonymous)
  if ($('share-link').value !== link) $('share-link').value = link;
  const host = s.hostId === myId;
  show('lb-tab-job', host);
  if (!host && $('lb-tab-job').getAttribute('aria-expanded') === 'true') selectLobbyTab($('lb-tab-crew'));
  const lv = s.level;
  const key = JSON.stringify([s.players.map(p => [p.id, p.name, p.char, p.bot, p.suit, p.ready, p.setup, p.team]), s.hostId, s.mode, s.difficulty, s.level?.seed, s.game, s.twist, s.floors, s.crewSize, s.teamN, (s.kicked || []).map(k => k.id), social.friends.map(f => f.name), social.friends.length, scene.pal]);
  if ($('lobby').dataset.key === key) return;
  $('lobby').dataset.key = key;
  for (const b of $('modes').children) { b.classList.toggle('on', b.dataset.mode === s.mode); b.disabled = !host || !!s.ranked; }
  for (const b of $('games').children) { b.classList.toggle('on', b.dataset.game === s.game); b.disabled = !host || !!s.daily; }
  const mine = { floors: s.level?.floors || 1, twist: s.twist };
  for (const b of $('twists').children) { b.classList.toggle('on', b.dataset.twist === mine.twist); b.disabled = !host || !!s.daily; }
  for (const b of $('teams').children) { const n = Number(b.dataset.teams); b.classList.toggle('on', n === (s.teamN || 0)); b.disabled = !host || !!s.ranked || s.game === 'sabotage' || (n === 3 && (s.crewSize || 4) < 6) || !!s.level?.tutorial; }
  for (const b of $('crew').children) { b.classList.toggle('on', Number(b.dataset.crew) === (s.crewSize || 4)); b.disabled = !host || !!s.ranked || !!s.level?.tutorial; } // the crew chief's call
  for (const b of $('floors').children) { b.classList.toggle('on', Number(b.dataset.floors) === mine?.floors); b.disabled = !host || !!s.daily || !!s.level?.classic; }
  { // in Simple view, say so when Advanced options are changing the job
    const on = []; if ((s.level?.floors || 1) > 1) on.push(`${s.level.floors} floors`); if (s.twist && s.twist !== 'none') on.push(TWIST_LABEL[s.twist] || s.twist);
    if (s.teamN) on.push(`${s.teamN} teams`); if ((s.crewSize || 4) !== 4) on.push(`${s.crewSize} movers`);
    setText('adv-summary', setupLevel === 'simple' && on.length ? `Advanced options on: ${on.join(' · ')}` : '');
  }
  setText('setup-note', s.daily ? '' : t('lobby.hostSetup', 'The crew chief picks the floors and twist.'));
  $('house-code').textContent = lv?.code || '';
  show('code-form', !!lv?.code && !s.daily);
  $('code-input').disabled = !host; $('code-form').querySelector('button').disabled = !host;
  $('code-input').placeholder = host ? 'Type a code' : 'Crew chief only';
  const mySuit = me?.suit || 'classic';
  $('suits').innerHTML = SUITS.filter(x => !x.cost || suitUnlocked(x.id, myProfile)).map(x => {
    const open = suitUnlocked(x.id, myProfile);
    const col = x.color === null ? 'conic-gradient(#ff8a3d 0 25%,#2ec4b6 0 50%,#7bd84a 0 75%,#a66cff 0)' : '#' + x.color.toString(16).padStart(6, '0');
    const need = x.games ? `${x.games} moves` : `${x.wins} wins`;
    return `<button class="suit ${x.id === mySuit ? 'on' : ''} ${open ? '' : 'locked'}" data-suit="${x.id}" style="background:${col}" title="${x.label}${open ? '' : ` · unlocks after ${need}`}" aria-label="${x.label} suit${open ? '' : ', locked'}">${open ? '' : '<span class="lk">🔒</span>'}</button>`;
  }).join('');
  $('game-desc').textContent = s.game === 'sabotage'
    ? '🤫 Pack the house, room by room, and load it all. Two secret saboteurs (one with 4–5 movers) wreck it from the inside. No clock: saboteurs win at 35% lost or by matching the crew; the crew wins by catching them, or driving off 70% safe. 4–6 movers.'
    : s.mode === 'load' ? '🧩 Full load: the house holds exactly one truckload. Pack it perfectly. Hold the action on the ramp to pull pieces back out.'
    : s.teamN ? `🤝 ${s.teamN} teams, one truck. Every point you score counts for your team. Steal from the other team, never your own.`
    : '🏆 Everyone for themselves. Most points still on the truck wins.';
  const movers = s.players.filter(p => !p.spectator);
  const bots = s.players.filter(p => p.bot);
  $('crew-overview-count').textContent = `${t('crew', 'Crew')} ${movers.length} / ${s.crewSize || 4}`;
  $('crew-overview-list').innerHTML = movers.slice(0, 3).map(player => {
    const status = player.id === s.hostId ? 'Crew chief' : player.bot ? 'AI mover' : player.ready ? 'Ready' : 'Not ready';
    return `<li>${portrait(player.char)}<span><b>${esc(player.name)}</b><small>${esc(tr(status))}</small></span></li>`;
  }).join('');
  // the crew as a list; status is words, not icons
  const row = (p) => {
    const st = p.id === s.hostId ? 'Crew chief' : p.bot ? 'AI mover' : p.spectator ? 'Watching' : p.local ? 'On the couch' : p.ready ? 'Ready' : 'Not ready yet';
    const isFriend = social.friends.some(f => f.name === p.name);
    const acts = (p.id !== myId ? [
      gate?.token && !p.bot && !isFriend ? `<button class="rowbtn" data-friend="${esc(p.id)}" aria-label="Add ${esc(p.name)} as a friend">+ Friend</button>` : isFriend && !p.bot ? '<span class="rowtag">Friend</span>' : '',
      host ? `<button class="rowbtn kick" data-kick="${esc(p.id)}" aria-label="${p.bot ? 'Remove' : 'Kick'} ${esc(p.name)} from the crew">${p.bot ? 'Remove' : 'Kick'}</button>` : '',
    ] : []).join('') + (!testMode && p.local && couchRun?.slots.some(x => x.id === p.id) ? `<button class="rowbtn" data-rename="${esc(p.id)}" aria-label="Rename ${esc(p.name)}">✎ Name</button>` : '');
    return `<li class="${p.id === myId ? 'me' : ''}"><span class="cl-pic">${portrait(p.char)}</span><b>${esc(p.name)}${p.id === myId ? ' <small>(you)</small>' : ''}</b><span class="cl-st ${p.ready || p.id === s.hostId || p.bot || p.local ? 'ok' : ''} ${p.id === s.hostId ? 'host' : ''}">${st}</span>${acts ? `<span class="cl-acts">${acts}</span>` : ''}</li>`;
  };
  if (s.teamN) { // a column per team, with a button to switch to it
    const cols = Array.from({ length: s.teamN }, (_, i) => i + 1).map(t => {
      const ms = movers.filter(p => p.team === t);
      const join = me && !me.spectator && me.team !== t ? `<button class="ghost small tjoin" data-team="${t}">Join ${TEAM_NAMES[t - 1]}</button>` : '';
      return `<div class="tcol" style="--tc:${TEAM_COLORS[t - 1]}"><h3>${teamChip(t)} <small>${ms.length}</small></h3><ul class="crew-list">${ms.map(row).join('')}</ul>${join}</div>`;
    }).join('');
    const watching = s.players.filter(p => p.spectator);
    $('lobby-players').innerHTML = `<h2>Crew <small>${movers.length} of ${s.crewSize || 4} movers · ${s.teamN} teams</small></h2><div class="tcols">${cols}</div>` + (watching.length ? `<ul class="crew-list">${watching.map(row).join('')}</ul>` : '');
  } else $('lobby-players').innerHTML = `<h2>Crew <small>${movers.length} of ${s.crewSize || 4} movers</small></h2><ul class="crew-list">` + s.players.map(row).join('') + '</ul>';
  show('kicked-sec', host && (s.kicked || []).length > 0);
  $('kicked-list').innerHTML = (s.kicked || []).map(k => `<li><b>${esc(k.name)}</b><button class="rowbtn" data-unkick="${esc(k.id)}">Let back in</button></li>`).join('');
  renderCrewSafety(s);
  renderInviteList(s);
  const waitingOn = s.players.filter(p => !p.bot && !p.local && !p.spectator && p.id !== s.hostId && !p.ready);
  const meReadyL = !!me?.ready;
  show('btn-ready-lobby', !host && !!me && !me.spectator);
  $('btn-ready-lobby').classList.toggle('on', meReadyL);
  $('btn-ready-lobby').textContent = tr(meReadyL ? 'Ready (tap to undo)' : 'I\'m ready');
  $('lobby-house').innerHTML = lv ? `🏠 <b>${esc(lv.name)}</b><small class="house-meta">${lv.rooms} rooms${(lv.floors || 1) > 1 ? ` on ${lv.floors} floors` : ''} · ${Math.round(lv.yard)} m to the truck</small>` : '';
  show('btn-reroll', host && lv && !lv.classic);
  show('bot-controls', !s.ranked && !s.daily && (host || bots.length > 0));
  markDiff($('lobby-diff'), s.difficulty);
  for (const b of $('lobby-diff').children) b.disabled = !host;
  show($('btn-addbot').parentElement, host);
  $('btn-addbot').disabled = movers.length >= (s.crewSize || 4);
  $('btn-rmbot').disabled = bots.length === 0;
  show('btn-start', host);
  $('btn-start').disabled = host && waitingOn.length > 0;
  if (host) {
    $('btn-start').textContent = tr(waitingOn.length ? `Waiting for ${waitingOn.length} to get ready` : 'Start the move');
    $('btn-start').classList.toggle('start-art-ready', !waitingOn.length);
  }
  $('lobby-wait').textContent = tr(!host ? (meReadyL ? 'You\'re ready. The crew chief 👑 starts when everyone is.' : 'Tap “I’m ready” when you are.')
    : waitingOn.length ? `Waiting on ${waitingOn.map(p => p.name).join(', ')}.`
    : s.game === 'sabotage' && movers.length < 4 ? 'Sabotage needs 4+ movers (6 is best). Add AI movers or invite friends.'
    : movers.length === 1 ? 'Add AI movers, or share the invite so friends can join.' : 'Everyone ready? Hit start!');
  $('btn-start').disabled = host && (waitingOn.length > 0 || (s.game === 'sabotage' && movers.length < 4));
  if (me && !me.spectator) prefChar = me.char;
  stepperize();
}
// the mover picker: pinned custom row, a grid of portrait tiles, one detail strip (same helper as the Locker)
const STAGE_ROSTER = [...CREW_ORDER, 'custom'];
const lobbyPicks = new Map();
const lobbyPadButtons = new Map();
let lobbyDrag = null;
function renderLobbyMover(s, me) {
  const id = lobbyPicks.get(myId) || me?.char || prefChar || 'nova';
  const custom = id === 'custom';
  const locked = !custom && !charUnlocked(id, myProfile) && me?.char !== id;
  const taken = !custom && s.players.find(p => p.id !== myId && !p.bot && p.char === id);
  setText('lobby-mover-name', custom ? customName() : charInfo(id).name);
  setText('lobby-mover-status', locked ? `🔒 ${unlockText(id)}` : taken
    ? t('mv.taken_by', 'Taken by {name}', { name: taken.name })
    : me?.char === id ? t('your_mover', 'Your mover') : '');
  show('lobby-edit', custom && !me?.spectator);
  const localIds = couchRun?.slots.map(slot => slot.id) || [];
  const crew = s.players.filter(p => !p.spectator);
  const lineup = me && !me.spectator ? [me, ...crew.filter(p => p.id !== myId)] : crew;
  scene.showLobbyCrew(lineup.map(p => {
    const own = p.id === myId;
    const local = localIds.includes(p.id);
    const pick = own ? id : local ? lobbyPicks.get(p.id) || p.char : p.char;
    return {
      playerId: p.id, id: pick, suit: p.suit, selected: own || local,
      ready: p.ready || p.bot || p.local || p.id === s.hostId,
      custom: pick === 'custom' ? own ? customOpts().custom : p.custom : null,
      locked: own ? locked : local && pick !== 'custom' && !charUnlocked(pick, null),
      name: p.bot ? `${p.name} · AI` : local ? `P${couchRun.slots.find(slot => slot.id === p.id).slot + 1} · ${p.name}` : own && couchRun ? `P1 · ${p.name}` : p.name,
    };
  }), $('lobby-stage'));
}
function stepLobbyMover(direction, connection = room) {
  if (!connection || snap?.phase !== 'lobby') return;
  const player = snap.players.find(p => p.id === connection.sessionId);
  if (!player || player.spectator) return;
  const own = player.id === myId;
  const index = Math.max(0, STAGE_ROSTER.indexOf(lobbyPicks.get(player.id) || player.char));
  const id = STAGE_ROSTER[(index + direction + STAGE_ROSTER.length) % STAGE_ROSTER.length];
  lobbyPicks.set(player.id, id);
  const taken = id !== 'custom' && snap.players.some(p => p.id !== player.id && !p.bot && p.char === id);
  if (!taken && (id === 'custom' || charUnlocked(id, own ? myProfile : null))) {
    connection.send('char', { id, ...(id === 'custom' && own ? customOpts() : {}) });
    if (own) {
      prefChar = id;
      try { localStorage.setItem('sm_char', id); } catch {}
    }
  }
  renderLobbyMover(snap, meNow());
  sfx('blip');
}
$('lobby-prev').onclick = () => stepLobbyMover(-1);
$('lobby-next').onclick = () => stepLobbyMover(1);
$('lobby-edit').onclick = () => {
  openBuilder();
};
const spinStage = $('lobby-spin');
spinStage.onpointerdown = event => {
  if (event.button !== 0 || lobbyDrag) return;
  lobbyDrag = { id: event.pointerId, x: event.clientX };
  spinStage.setPointerCapture(event.pointerId);
};
spinStage.onpointermove = event => {
  if (event.pointerId !== lobbyDrag?.id) return;
  scene.rotateLobbyMover((event.clientX - lobbyDrag.x) * 0.018);
  lobbyDrag.x = event.clientX;
};
spinStage.onlostpointercapture = event => {
  if (event.pointerId === lobbyDrag?.id) lobbyDrag = null;
};
spinStage.onkeydown = event => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
  event.preventDefault();
  scene.rotateLobbyMover(event.key === 'ArrowLeft' ? -0.24 : 0.24);
};
$('code-form').addEventListener('submit', (e) => { e.preventDefault(); const v = $('code-input').value.trim(); if (v && room) { room.send('seed', { code: v }); $('code-input').value = ''; } });
$('teams').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) { room.send('teams', { n: Number(b.dataset.teams) }); sfx('blip'); } });
$('lobby-players').addEventListener('click', (e) => { const b = e.target.closest('.tjoin'); if (b && room) { room.send('team', { t: Number(b.dataset.team) }); sfx('blip'); } });
$('crew').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) { room.send('crew', { size: Number(b.dataset.crew) }); sfx('blip'); } });
$('floors').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) room.send('floors', { floors: Number(b.dataset.floors) }); });
$('twists').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) room.send('twist', { twist: b.dataset.twist }); });
$('suits').addEventListener('click', (e) => {
  const b = e.target.closest('.suit');
  if (!b || !room) return;
  if (b.classList.contains('locked')) { toast(`🔒 ${b.title}`); return; }
  room.send('suit', { id: b.dataset.suit }); sfx('blip');
});
$('games').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) room.send('game', { game: b.dataset.game }); });
$('modes').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) room.send('mode', { mode: b.dataset.mode }); });
$('btn-start').onclick = () => room?.send('start');
$('btn-lobby-leave').onclick = () => leaveToMenu(false);
$('btn-reroll').onclick = () => { room?.send('reroll'); sfx('blip'); };
$('btn-addbot').onclick = () => room?.send('addBot');
$('btn-rmbot').onclick = () => room?.send('removeBot');
$('lobby-diff').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && room) { room.send('difficulty', { level: b.dataset.level }); try { localStorage.setItem('sm_diff', b.dataset.level); } catch {} } });
$('hud-help').onclick = () => room?.send('help');
$('btn-help').addEventListener('pointerdown', (e) => { e.preventDefault(); room?.send('help'); });
$('chat-toggle').onclick = () => {
  const collapsed = $('chat').classList.toggle('collapsed');
  if (!collapsed) $('quickchat').querySelector('button')?.focus();
};
const buzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch {} };
const syncMusic = () => { $('hud-music').style.opacity = isMusicOn() ? '1' : '.4'; };
$('hud-music').onclick = () => { setMusic(!isMusicOn()); syncMusic(); };
syncMusic();
// quick chat: preset allowlist only (no free typing, no chat log; renders as 3D speech bubbles)
function renderQuickChat(s) {
  const box = $('quickchat');
  if (!box) return;
  const phase = s?.phase;
  const category = phase === 'meeting' ? 'meeting' : phase === 'playing' ? 'play' : 'lobby';
  const items = [];
  if (category === 'meeting') {
    const others = (s?.players || []).filter(p => p.id !== myId && !p.spectator && !p.out);
    for (const p of others.slice(0, 3)) {
      items.push({ presetId: 'accuse', targetId: p.id, text: `It was ${p.name}!` });
    }
  }
  for (const preset of QUICK_CHAT_PRESETS) {
    if (preset.category === category) items.push({ presetId: preset.id, text: preset.text });
  }
  const key = items.map(it => `${it.presetId}:${it.targetId || ''}:${it.text}`).join('|');
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const nodes = items.map(it => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.presetId = it.presetId;
    if (it.targetId) btn.dataset.targetId = it.targetId;
    btn.textContent = it.text;
    return btn;
  });
  box.replaceChildren(...nodes);
}
$('quickchat').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-preset-id]');
  if (!b || !room) return;
  const payload = { presetId: b.dataset.presetId };
  if (b.dataset.targetId) payload.targetId = b.dataset.targetId;
  room.send('chat', payload);
  buzz(10);
  if (snap?.phase === 'playing') $('chat').classList.add('collapsed');
});
// installable app
let installPrompt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; show('btn-install'); });
$('btn-install').onclick = async () => { if (!installPrompt) return; installPrompt.prompt(); const r = await installPrompt.userChoice.catch(() => null); if (r?.outcome === 'accepted') track('install'); installPrompt = null; show('btn-install', false); };
if ('serviceWorker' in navigator && location.port !== '5173') addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
const syncSound = () => { $('hud-sound').textContent = isMuted() ? '🔇' : '🔊'; };
$('hud-sound').onclick = () => { setMuted(!isMuted()); syncSound(); };
syncSound();
$('hud-callout').onclick = () => room?.send('callout');
$('btn-copy').onclick = async () => {
  track('share_click'); track('friend_invited');
  const link = $('share-link').value;
  try { await navigator.clipboard.writeText(link); $('btn-copy').textContent = t('m.copied', 'Copied!'); toast('📋 Invite link copied'); setTimeout(() => ($('btn-copy').textContent = t('m.copyinvite', 'Copy invite link')), 1500); }
  catch { $('share-link').select(); try { document.execCommand('copy'); } catch {} }
};
if (navigator.share) show('btn-share', true);
$('btn-share').onclick = async () => {
  track('share_click');
  try { await navigator.share({ title: 'Just Move It!', text: 'Join my moving crew in Just Move It!', url: $('share-link').value }); } catch {}
};
$('btn-invite-join').onclick = () => { const r = roomFromUrl(); if (r) play(() => { track('join_click'); connect(r); }); };
$('btn-invite-no').onclick = () => { history.replaceState(null, '', location.pathname); show('invite-offer', false); };

// ---------- HUD ----------
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function renderHud(s, me) {
  renderContextKeys(s, me);
  const vg = $('vignette').classList; // screen edges: tired (blue-grey), hurt (red), the last 20 seconds (a slow red pulse)
  vg.toggle('tired', !!me && (me.energy ?? 1) < 0.25 && !(me.injured > 0) && !me.downed);
  vg.toggle('hurt', !!me && (me.injured > 0 || !!me.downed));
  vg.toggle('urgent', s.phase === 'playing' && s.mode !== 'load' && !s.level?.tutorial && s.timeLeft <= 20);
  setText('hud-timer', testMode && s.testLeft != null ? fmt(s.testLeft) : s.level?.tutorial ? 'Training' : s.mode === 'load' ? `Full load · ${fmt(s.timeLeft)}` : fmt(s.timeLeft));
  const tut = s.tutorial;
  show('coach', !!tut && s.phase === 'playing');
  if (tut) {
    const keys = isTouch ? { ACT: t('coach.bigbtn', 'the big button'), ROT: t('rotate', 'Rotate'), HELP: t('need_a_hand', 'Need a hand') }
      : input.pad.connected ? { ACT: 'A', ROT: 'X', HELP: 'Y' } : { ACT: keyName(input.binds.action), ROT: keyName(input.binds.rotate), HELP: keyName(input.binds.help) };
    setText('coach-text', tr(tut.text || '').replace(/Tap \{ROT\}/g, isTouch ? 'Use {ROT}' : 'Tap {ROT}').replace(/\{(ACT|ROT|HELP)\}/g, (_, k) => keys[k]));
    setHTML('coach-dots', Array.from({ length: tut.total || 0 }, (_, i) => `<i class="${i < tut.step ? 'done' : ''}"></i>`).join(''));
    setText('coach-step', tut.total ? t('coach.step', '· step {n} of {total}', { n: Math.min(tut.step + 1, tut.total), total: tut.total }) : '');
  }
  scene.tutorialTarget = tut?.target || null;
  $('hud-timer').classList.toggle('low', s.mode !== 'load' && s.timeLeft <= 20);
  if (me) {
    setText('hud-score', `${me.score} pts`);
    const sabotage = s.game === 'sabotage';
    setText('hud-strikes', me.out ? '🚪 OFF THE TRUCK' : me.downed ? `DOWNED${me.reviveProg > 0 ? ` ${Math.round(me.reviveProg * 100)}%` : ''}` : sabotage ? (myRole ? '🕵️ Saboteur' : '🧰 Crew') : `Strikes ${me.strikes}/2`);
    $('hud-strikes').classList.toggle('role-sab', sabotage && !!myRole);
    show('hud-crew', sabotage);
    if (sabotage) { setText('hud-crew', s.overtime ? `⏰ Crew ${s.crewScore}` : `🧰 Crew ${s.crewScore}`); $('hud-crew').classList.toggle('drain', !!s.overtime); }
  }
  setText('hud-truck', `${s.loadedCount}/${s.totalItems} ${isTouch ? t('m.h.intruckshort', 'in truck') : t('m.h.intruck', 'in the truck')}`);
  const held = me?.carry ? s.items.find(i => i.id === me.carry) : null;
  updateCarryBadge(held, me);
  const needHand = !!held && !me.loadMode && needsTwo(held.type, s.twist === 'zerog') && held.n === 1 && s.players.filter(p => !p.out && !p.spectator).length > 1 && s.phase === 'playing';
  show('hud-help', needHand && !isTouch);
  show('btn-help', needHand && isTouch);
  // phones: the stick also moves the aim in the truck; drag on the truck aims, a quick swipe turns the piece
  const aiming = !!me?.loadMode && s.phase === 'playing';
  document.body.classList.toggle('aiming', aiming);
  show('dpad', aiming && isTouch);                          // phones: aim with the D-pad (or drag on the truck)
  show('joyzone', !aiming && isTouch && s.phase !== 'meeting');
  const it0 = aiming && me.carry ? s.items.find(i => i.id === me.carry) : null, turns = !!it0 && orientations(it0.type).length > 1;
  const fdNow = !aiming && me?.flatDolly && !me.carry ? s.items.find(i => i.id === me.flatDolly) : null, fdPiece = fdNow?.piece && s.items.find(i => i.id === fdNow.piece);
  show('btn-rot', turns || (!!fdPiece && flatTurns(fdPiece.type) && s.phase === 'playing')); // pushing a bed or couch: long-ways ⇄ sideways
  show('btn-flip', turns && new Set(orientations(it0.type).map(o => o.h)).size > 1);
  // pack the house: the button is up whenever this mover may call (after the cooldown, or any time with proof); a refused
  // call is answered by a toast saying when the next one is possible (server: SabotageGame.meetingPass, rules in shared/sabotage.js)
  const canCall = s.sab
    ? s.phase === 'playing' && me && !me.out && !me.spectator && !me.ghost && s.players.filter(p => !p.spectator).length > 2 && (s.meetingCd <= 0 || !!myMeet?.proof)
    : s.phase === 'playing' && s.canCallOut && (s.openBreaks > 0 || s.game === 'sabotage') && me && !me.out && !me.spectator;
  show('hud-callout', canCall && !isTouch);
  show('btn-callout', canCall);
  // pack the house: no clock; the lost % and (Driver, or everyone with 4) the live safety; the role button; the job list
  const sabOn = !!s.sab && s.phase !== 'lobby';
  show('hud-timer', !sabOn || testMode); show('hud-strikes', !sabOn && s.game !== 'sabotage');
  show('sab-lost', sabOn); show('sab-safety', sabOn && (myRoleName === 'driver' || !Object.values(s.sab.roles || {}).includes('driver')));
  if (sabOn) {
    setText('sab-lost', `💥 Lost ${s.sab.lostPct}%${assistOn() && s.sab.lostPct >= s.sab.lossLine - 8 ? ' ⚠ HIGH' : ''}`); $('sab-lost').classList.toggle('danger', s.sab.lostPct >= s.sab.lossLine - 8);
    setText('sab-safety', `🚚 Safety ${s.sab.safety}%${assistOn() ? (s.sab.safety < s.sab.safetyLine ? ' ⚠ LOW' : ' ✔ OK') : ''}`); $('sab-safety').classList.toggle('danger', s.sab.safety < s.sab.safetyLine);
  }
  const roleBtn = sabOn && s.phase === 'playing' && me && !me.out && !me.ghost && (myRoleName === 'saboteur' || myRoleName === 'inspector');
  const rbText = myRoleName === 'inspector' ? '🔎 INSPECT' : '🤫 SABOTAGE';
  show('hud-sab', roleBtn && !isTouch); show('btn-sab', roleBtn && isTouch);
  if (roleBtn) { $('hud-sab').innerHTML = `${rbText} <kbd>${input.pad.connected ? 'RT' : keyName(input.binds.sabotage)}</kbd>`; setText('btn-sab-label', myRoleName === 'inspector' ? 'Inspect' : 'Sabotage'); }
  show('sab-jobs-box', sabOn && s.phase === 'playing' && myJobs.length > 0);
  if (sabOn) setHTML('sab-jobs', myJobs.map(j => `<li>${esc(j)}</li>`).join(''));
  setText('dash-label', me?.loadMode ? 'Back' : 'Dash');
  // energy: one friendly tip per round the first time you run low
  if (me && s.phase === 'playing' && (me.energy ?? 1) < 0.3 && !(me.injured > 0) && energyTipRound !== s.level?.seed) { energyTipRound = s.level?.seed; toast('⚡ Running out of energy! Slow down, or stop for a second to catch your breath, before you get hurt.'); }
  renderDuel(s);
  // compact: a strip of avatar + score chips (names only where there's room); you're highlighted, leader gets a crown
  const teamRow = s.teams ? [...s.teams].sort((a, b) => b.score - a.score).map((t, i) => `<div class="sb team" style="--tc:${TEAM_COLORS[t.t - 1]}">${i === 0 && t.score > 0 ? '<i class="crown">👑</i>' : ''}<span class="nm">${teamMark(t.t)}${t.name}${me?.team === t.t ? ' (you)' : ''}</span><b>${t.score}</b></div>`).join('') : '';
  setHTML('scoreboard', teamRow + [...s.players].filter(p => !p.spectator).sort((a, b) => b.score - a.score)
    .map((p, i) => `<div class="sb ${p.out ? 'out' : ''} ${p.ghost ? 'ghost' : ''} ${p.id === myId ? 'me' : ''} ${p.team ? 'tm' : ''} ${myPartners.includes(p.id) ? 'partner' : ''}" ${p.team ? `style="--tc:${TEAM_COLORS[p.team - 1]}"` : ''} title="${esc(p.name)}">${i === 0 && p.score > 0 ? '<i class="crown">👑</i>' : ''}${portrait(p.char)}<span class="nm">${teamMark(p.team)}${p.id === myId ? 'You' : esc(p.name)}</span><b>${p.score}</b>${p.strikes ? `<em>${'✖'.repeat(p.strikes)}</em>` : ''}</div>`).join(''));
  renderPrompt(s, me);
  layoutPopups();
}

function nearest(s, me) {
  let best = null, bd = 1.7;
  for (const it of s.items) {
    const grab = !me.carry && ((it.state === 'carried' && !needsTwo(it.type, s.twist === 'zerog') && it.n === 1) || (it.state === 'pushed' && it.pusher && it.pusher !== myId)); // someone else's box or dolly
    const stealable = grab || (it.state === 'carried' && needsTwo(it.type, s.twist === 'zerog') && it.n === 2 && !me.carry);
    if (it.state !== 'floor' && !(it.state === 'carried' && needsTwo(it.type, s.twist === 'zerog') && it.n === 1) && !stealable) continue;
    if ((it.fl || 0) !== (me.fl || 0)) continue; // right above or below you is not within reach
    const d = Math.hypot(it.x - me.x, it.z - me.z) - (ITEM_TYPES[it.type].w > 1 ? 0.6 : 0);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

/** what to press for the main action on this device */
const actKey = () => (isTouch ? 'the big button' : input.pad.connected ? 'A' : keyName(input.binds.action));
/** which room (index) a point is in, floors included; -1 outside (as the server works it out) */
function roomIdx(x, z) {
  const L = scene.level; if (!L) return -1;
  const k = L.floorOf ? L.floorOf(z) : 0, zz = z - FLOOR_DZ * k;
  return L.rooms.findIndex(r => (r.storey || 0) === k && x >= r.x0 && x <= r.x1 && zz >= r.z0 && zz <= r.z1);
}
/** the belongings pile or flat-box stack in reach (pack the house) */
function nearestSabProp(s, me) {
  let best = null, bd = 1.3;
  for (const i of s.items) if ((i.type === 'stuff' || i.type === 'roomflats' || i.type === 'pile') && Math.hypot(i.x - me.x, i.z - me.z) < bd) { bd = Math.hypot(i.x - me.x, i.z - me.z); best = i; }
  return best;
}
function renderPrompt(s, me) {
  let text = '', action = 'ACTION';
  if (!me) return;
  if (me.spectator) text = '👀 Spectating — you join next round';
  else if (me.out) text = '👻 You got kicked off the truck. Float around and watch!';
  else if (me.downed) {
    const pct = Math.round((me.reviveProg || 0) * 100);
    text = `Downed — a teammate can hold still beside you (${RULES.REVIVE_SECONDS}s) to revive${pct > 0 ? ` (${pct}%)` : ''}`;
    action = 'DOWNED';
  }
  else if (s.phase === 'meeting') text = '';
  else if (me.loadMode && me.unloading) {
    text = scene.pullTarget ? `↩️ ${isTouch ? 'Pull out takes' : actKey() + ' pulls'} the ${scene.pullTarget.toLowerCase()} off this stack · ${isTouch ? 'Back' : keyName(input.binds.dash)} to leave` : '↩️ Aim at a stack to pull its top piece';
    action = 'PULL';
  } else if (me.loadMode) {
    const it = s.items.find(i => i.id === me.carry);
    const f = it ? footprint(it.type, me.cursor?.rot || 0) : null;
    const turn = it && orientations(it.type).length > 1 ? ` · ${isTouch ? 'Rotate / Flip' : input.pad.connected ? 'X rotate · RB flip' : `${keyName(input.binds.rotate)} rotate · ${keyName(input.binds.flip)} flip`} (${ORIENT_LABEL(f)} ${f.w}×${f.d}×${f.h})` : '';
    text = scene.ghostOk === false ? '⛔ Doesn’t fit there, aim somewhere else' : scene.ghostIssue ? `⚠️ ${scene.ghostIssue.text}. Aim somewhere else${scene.ghostIssue.bad ? '!' : ' (or turn it)'}` : isTouch ? `D-pad or drag to aim · Place${f && orientations(it.type).length > 1 ? ` · ${ORIENT_LABEL(f)} ${f.w}×${f.d}×${f.h}` : ''}` : (input.pad.connected ? '🎯 Stick to aim · A drop · B back' : `🎯 Move or point to aim · ${keyName(input.binds.action)} or right click drop · ${keyName(input.binds.dash)} back`) + turn;
    action = 'DROP';
  } else if (s.phase === 'playing' && me.team > 0 && s.players.some(p => canRevive(me, p, RULES.REVIVE_RADIUS * 1.6))) {
    const mate = s.players.find(p => canRevive(me, p, RULES.REVIVE_RADIUS * 1.6));
    const pct = Math.round((mate.reviveProg || 0) * 100);
    text = `Hold still next to ${mate.name} to revive (${pct}%)`;
    action = 'REVIVE';
  } else if (!me.carry && !me.dolly && !s.level?.tutorial && s.loadedCount > 0 && Math.abs(me.z) < 2.4 && me.x > 9.4 && me.x < 13) {
    text = `🧩 Hold ${actKey()} to unload pieces from the truck and repack`;
    action = 'HOLD ↩️';
  } else if (me.flatDolly && !me.carry) {
    const d = s.items.find(i => i.id === me.flatDolly), pc = d?.piece && s.items.find(i => i.id === d.piece);
    const n = d?.stack?.length || 0;
    const rotKey = isTouch ? 'Rotate' : input.pad.connected ? 'X' : keyName(input.binds.rotate);
    text = pc ? `🛞 ${ITEM_TYPES[pc.type].label} on the furniture dolly${flatTurns(pc.type) ? ` (${d.rot ? 'sideways' : 'long-ways'} · ${rotKey} turns it)` : ''} · push it to the 🚚 truck and place it yourself · no boxes with it`
      : n >= 4 ? `🛞 4 boxes · full! Easy on the speed and the corners or one slides off (fragile breaks)`
      : n ? `🛞 ${n} box${n > 1 ? 'es' : ''} on the furniture dolly · tap ${actKey()} by a box to add one (up to 4) · push to the 🚚 truck`
      : `🛞 Furniture dolly · tap ${actKey()} by a piece of furniture, or by boxes (up to 4) · take desks/tables apart first`;
    action = pc || n >= 4 ? 'SET DOWN' : 'LOAD';
  } else if (me.dolly && !me.carry) {
    const d = s.items.find(i => i.id === me.dolly);
    const n = d?.stack?.length || 0, rider = (d?.stack || []).map(id => s.items.find(i => i.id === id)).find(i => i && !DOLLY_BOXES.includes(i.type));
    if (rider) { text = `🛒 ${ITEM_TYPES[rider.type].label} on the dolly · push it to the 🚚 truck and place it yourself · no boxes with it`; action = 'SET DOWN'; }
    else text = d?.strain > 0.25 ? '⚠️ A heavy box is crushing the box under it! Get to the truck or restack.'
      : n ? `🛒 Dolly ${n}/3 · ${n < 3 ? `tap ${actKey()} by a box to add it · ` : ''}push it to the truck to unload, top box first`
      : `🛒 Dolly 0/3 · tap ${actKey()} next to boxes to stack them, or by a dresser (one piece, on its own)`;
    if (!rider) action = n < 3 ? 'STACK' : 'SET DOWN';
  } else if (s.sab && s.items.find(i => i.id === me.carry)?.type === 'flatbox') { // pack the house: flat boxes go to the rooms
    const fb = s.items.find(i => i.id === me.carry), n = fb.count || 1, st = s.items.find(i => i.type === 'flatstack');
    const ri = roomIdx(me.x, me.z), left = ri >= 0 ? new Map(s.sab.quota).get(ri) || 0 : 0, nm = ri >= 0 ? scene.level.rooms[ri].name.toLowerCase() : '';
    const stuff = s.items.find(i => i.type === 'stuff' && Math.hypot(i.x - me.x, i.z - me.z) < 1.3);
    if (st && Math.hypot(st.x - me.x, st.z - me.z) < 1.6 && n < 3) { text = `📦 ${n} flat box${n > 1 ? 'es' : ''} · TAP for another (up to 3), then take them to a room that needs packing`; action = 'TAKE'; }
    else if (stuff) { text = `📦 HOLD to pack these belongings (uses one of your flat boxes) · or TAP to set your ${n} down in the ${nm}`; action = 'PACK'; }
    else if (left > 0) { text = `📦 TAP to set ${n} flat box${n > 1 ? 'es' : ''} down in the ${nm} · then HOLD at a pile of belongings to pack it`; action = 'SET DOWN'; }
    else { const need = (s.sab.quota || []).filter(([, q]) => q > 0).map(([r]) => scene.level.rooms[r]?.name).filter(Boolean).slice(0, 3);
      text = `📦 ${n} flat box${n > 1 ? 'es' : ''} · take them to a room that needs packing${need.length ? `: ${need.join(', ')}` : ''}`; action = 'CARRY'; }
  } else if (s.sab && !me.carry && !me.dolly && !me.flatDolly && (() => { const t = nearestSabProp(s, me); return t && (t.type === 'stuff' || t.type === 'roomflats'); })()) {
    const t = nearestSabProp(s, me);
    if (t.type === 'roomflats') { text = `📦 ${t.count} flat box${t.count > 1 ? 'es' : ''} for this room · HOLD at a pile of belongings to pack · TAP to pick some up`; action = 'TAKE'; }
    else {
      const flats = s.items.find(i => i.type === 'roomflats' && i.room === t.room)?.count || 0;
      text = flats ? `📦 HOLD to pack these belongings into a box (${flats} flat box${flats > 1 ? 'es' : ''} in this room) · faster with a partner` : '📦 No flat boxes in this room yet: bring some from the stack by the truck and set them down here';
      action = flats ? 'PACK' : 'ACTION';
    }
  } else if (me.carry) {
    const it = s.items.find(i => i.id === me.carry);
    const t = it && ITEM_TYPES[it.type];
    if (t && needsTwo(it.type, s.twist === 'zerog') && it.n === 1 && s.players.filter(p => !p.out && !p.spectator).length > 1) text = `💪 Need a crewmate on the other end of the ${t.label.toLowerCase()} · ${isTouch ? 'Need a hand' : input.pad.connected ? 'Y' : keyName(input.binds.help)} calls for help`;
    else if (t) text = `Carrying ${t.label}${t.heavy && !t.furniture ? ' (heavy = slow!)' : ''} → take it to the 🚚 LOAD ZONE`;
    action = 'SET DOWN';
    // a parked dolly with room right here: the tap puts it on
    const isBox = DOLLY_BOXES.includes(it?.type);
    const riderOf = (d) => d.type === 'flatdolly' ? (d.piece ? s.items.find(i => i.id === d.piece) : null) : (d.stack || []).map(id => s.items.find(i => i.id === id)).find(i => i && !DOLLY_BOXES.includes(i.type));
    const near = it ? s.items.filter(d => (d.type === 'dolly' || d.type === 'flatdolly') && d.state === 'floor' && Math.hypot(d.x - me.x, d.z - me.z) <= 1.9) : [];
    const dl = near.find(d => !riderOf(d) && (d.type === 'dolly' ? (isBox ? (d.stack?.length || 0) < 3 : handTruckPiece(it.type) && !(d.stack?.length))
      : isBox ? (d.stack?.length || 0) < 4 : t?.furniture && !(d.stack?.length) && !(t.needsDisassemble && it.assembled)));
    const full = !dl && near.find(d => riderOf(d)); // a piece of furniture rides a dolly on its own: say so before the tap
    if (dl) { text = `TAP to put the ${t.label.toLowerCase()} on the ${dl.type === 'dolly' ? 'dolly' : 'furniture dolly'}`; action = 'STACK'; }
    else if (full) text = `⛔ The ${ITEM_TYPES[riderOf(full).type].label.toLowerCase()} rides that ${full.type === 'dolly' ? 'dolly' : 'furniture dolly'} on its own: nothing else goes on it`;
  } else {
    const it = nearest(s, me);
    if (it) {
      const t = ITEM_TYPES[it.type];
      const loadedDolly = (it.type === 'dolly' || it.type === 'flatdolly') && it.state === 'floor' && (it.stack?.length || it.piece);
      if (loadedDolly) { text = `TAP to push the ${it.type === 'dolly' ? 'dolly' : 'furniture dolly'} · HOLD to take the top ${it.piece ? 'piece' : 'box'} off`; action = 'PUSH'; }
      else if (it.assembled) { text = `🔧 HOLD to disassemble the ${t.label.toLowerCase()}`; action = 'HOLD 🔧'; }
      else if (it.state === 'pushed') { text = `⚔️ TAP to fight for the ${t.label.toLowerCase()}${it.stack?.length || it.piece ? ' and its load' : ''}: a 5-second tap battle!`; action = 'STEAL'; }
      else if (it.state === 'carried' && !needsTwo(it.type, s.twist === 'zerog')) { text = `⚔️ TAP to fight for that ${t.label.toLowerCase()}: a 5-second tap battle!`; action = 'STEAL'; }
      else if (it.state === 'carried' && it.n === 2) { text = `⚔️ TAP to steal an end of the ${t.label.toLowerCase()}: a 5-second tap battle!`; action = 'STEAL'; }
      else if (it.state === 'carried') { text = `💪 TAP to grab the other end of the ${t.label.toLowerCase()}`; action = 'LIFT'; }
      else if (t.needsWrap && !it.wrapped && s.sab?.padsOut) { text = `🧣 The moving pads are gone: refill them at the garage shelf by the breaker box · TAP to grab the ${t.label.toLowerCase()} as-is`; action = 'GRAB'; }
      else if (t.needsWrap && !it.wrapped) { text = `🧣 HOLD to pad-wrap the ${t.label.toLowerCase()} · TAP to grab as-is`; action = 'WRAP/GRAB'; }
      else if (it.type === 'padcrate') { text = s.sab?.padsOut ? '🧣 The pads were stashed! Refill them at the garage shelf by the breaker box (HOLD there)' : '🧣 Moving pads: no need to carry them. HOLD next to a piece of furniture to pad-wrap it'; action = 'ACTION'; }
      else if (it.type === 'breaker') { text = s.sab?.padsOut || s.sab?.dark?.length ? '💡 HOLD to flip the breaker and refill the moving pads' : '💡 Breaker box and pad shelf: HOLD here when the lights go out or the pads are gone'; action = 'ACTION'; }
      else { text = `TAP to pick up ${t.label}${needsTwo(it.type, s.twist === 'zerog') ? ' (2-mover lift)' : t.teamCarry ? ' (weightless: one mover is enough)' : ''}`; action = 'GRAB'; }
      if (me.task) {
        const pct = Math.round(100 * holdP(s, me));
        text = `${HOLD_WORD[me.task.kind] || '🔧 Working'}… keep holding! ${pct}% ${'▰'.repeat(Math.round(pct / 10))}${'▱'.repeat(10 - Math.round(pct / 10))}`;
      }
    }
  }
  if (myDuel) { text = ''; action = 'TAP'; } // tap battle: the panel explains; the big button mashes
  setText('prompt', text);
  show('prompt', !!text && !s.tutorial); // in training the Coach does the talking
  // the big button says what it will do right now
  const WORD = { 'PACK': ['Pack', 'hold'], 'TAKE': ['Take', 'tap'], 'CARRY': ['Carry', ''], 'ACTION': ['Grab', ''], 'GRAB': ['Grab', ''], 'SET DOWN': ['Drop', ''], 'DROP': ['Place', ''], 'PULL': ['Pull out', ''],
    'HOLD ↩️': ['Unload', 'hold'], 'STACK': ['Stack', ''], 'LOAD': ['Load', ''], 'LIFT': ['Lift', ''], 'STEAL': ['Steal', ''], 'TAP': ['Tap!', 'tap battle'],
    'WRAP/GRAB': ['Wrap', 'hold · tap grabs'], 'PUSH': ['Push', 'hold: take off'], 'HOLD 🔧': ['Take apart', 'hold'] };
  const [w, sub] = WORD[action] || [action, ''];
  if ($('action-label').textContent !== w) setText('action-label', w);
  // nothing in reach (a plant, a built-in bookshelf, an empty corner): the button greys out, so it's clear what can be picked up
  $('btn-action').classList.toggle('sheet-place', action === 'DROP');
  const idle = action === 'ACTION' && !myDuel && !me.carry && !me.dolly && !me.flatDolly;
  if ($('btn-action').classList.contains('idle') !== idle) $('btn-action').classList.toggle('idle', idle);
  const taskP = me.task ? holdP(s, me) : 0;
  setText('action-sub', me.task ? `keep holding · ${Math.round(taskP * 100)}%` : sub);
  $('btn-action').style.setProperty('--hold', me.task ? `${Math.round(taskP * 360)}deg` : '0deg'); // a ring fills round the button
  $('btn-action').classList.toggle('holding', !!me.task);
  // my own sabotage / inspection: only I am told about it (the server keeps it out of the shared snapshot)
  if (myHold) {
    const now = performance.now(); if (s.phase === 'playing') myHold.done += (now - myHold.last) / 1000; myHold.last = now;
    const pct = Math.min(100, Math.round(100 * myHold.done / myHold.secs));
    setText('prompt', `${myRoleName === 'inspector' ? '🔎 Inspecting' : '🤫 Sabotaging'}… stay put! ${pct}% ${'▰'.repeat(Math.round(pct / 10))}${'▱'.repeat(10 - Math.round(pct / 10))}`);
  }
}
const HOLD_WORD = { wrap: '🧣 Wrapping', disassemble: '🔧 Taking it apart', pack: '📦 Packing', retape: '🩹 Re-taping', fixWheel: '🔧 Fixing the wheel',
  breaker: '💡 Flipping the breaker', refillPads: '🧣 Refilling the pads', restrap: '🪢 Strapping the load', unstack: '📦 Unstacking' };
/** how far along my hold is: a pack/repair keeps it on me, wrapping and taking apart on the piece */
function holdP(s, me) { return me.task.p ?? s.items.find(i => i.id === me.task.id)?.task?.p ?? 0; }

// ---------- pop-ups: one clear priority ----------
// Lanes: the task line (#prompt: what to do / hold progress) is never covered; toasts stack in their own lane (top left)
// and move down below the task line or the Coach wherever they would overlap them; the centre of the screen shows one
// message at a time (a tap battle, then the role card, then verdicts, queued) and sits below the toast lane.
const centreQ = []; let centreUntil = 0;
function centreMsg(text, ms = 4500) { centreQ.push({ text, ms }); pumpCentre(); }
function pumpCentre() {
  const v = $('verdict'), now = performance.now();
  const busy = !$('duel').classList.contains('hidden') || !$('role').classList.contains('hidden'); // these own the centre
  if (busy) { if (!v.classList.contains('hidden')) { show(v, false); centreUntil = 0; } return; } // (what was showing is dropped; the queue waits)
  if (now < centreUntil) return;
  if (!centreQ.length) { if (!v.classList.contains('hidden')) show(v, false); return; }
  const m = centreQ.shift();
  v.textContent = tr(m.text); v.style.top = ''; show(v); centreUntil = now + m.ms;
  setTimeout(pumpCentre, m.ms + 20);
}
setInterval(pumpCentre, 250); // a queued message goes up as soon as the centre is free (a duel ended, the role card went)
const shownBox = (e) => !!e && !e.classList.contains('hidden') && e.getClientRects().length > 0 && getComputedStyle(e).display !== 'none';
function layoutPopups() {
  const box = $('toasts'), v = $('verdict');
  // toasts: below the task line / the Coach where they share the same strip of screen
  let top = '';
  if (box.children.length && box.offsetParent) { // (nothing to do while the HUD is hidden)
    box.style.top = '';
    const tb = box.getBoundingClientRect(), right = tb.left + Math.max(tb.width, 1);
    let push = 0;
    for (const e of [$('prompt'), $('coach')]) {
      if (!shownBox(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.left < right && r.right > tb.left && r.bottom > tb.top - 4 && r.top < tb.top + Math.max(tb.height, 40)) push = Math.max(push, r.bottom + 8);
    }
    if (push) top = `${Math.round(push - box.offsetParent.getBoundingClientRect().top)}px`;
    if (box.style.top !== top) box.style.top = top;
  }
  // the centre message: never over the toast lane or the task line
  if (shownBox(v)) {
    const others = [...box.children, $('prompt')].filter(shownBox).map(e => e.getBoundingClientRect());
    const vr = v.getBoundingClientRect(), clash = others.filter(r => r.left < vr.right && r.right > vr.left && r.top < vr.bottom && r.bottom > vr.top);
    if (clash.length) {
      const below = Math.max(...clash.filter(r => r.top < vr.top + vr.height / 2).map(r => r.bottom), 0);
      if (below) v.style.top = `${Math.round(below + 12 + vr.height / 2)}px`; // (top is the centre: translate(-50%, -50%))
    }
  }
}

// ---------- events ----------
/** Little box labels at the top of the screen. At most two at once (an important one bumps an ordinary one), the same
 *  message never twice in a row, and a tip (a private hint from the server) only once per round. */
const toastSeen = new Map(); let toastRound = null;
function toast(text, cls = '', opts = {}) {
  text = tr(text);
  const now = performance.now(), key = String(text).replace(/\d+/g, '#');
  if (snap?.level?.seed !== toastRound) { toastRound = snap?.level?.seed; toastSeen.clear(); }
  const last = toastSeen.get(key);
  if (last !== undefined && (opts.tip || now - last < 8000)) return; // seen it: tips once a round, anything else not within 8 s
  toastSeen.set(key, now);
  const box = $('toasts'), important = !!cls;
  if (box.children.length >= 2) {
    const plain = [...box.children].reverse().find(c => !c.classList.contains('crunch') && !c.classList.contains('help'));
    if (!important && !plain) return;
    (plain || box.lastChild).remove();
  }
  const el = document.createElement('div');
  el.className = 'toast ' + cls;
  el.textContent = text;
  box.prepend(el);
  layoutPopups();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, important ? 4500 : 2800);
}
function onEvent(e) {
  if (e.kind === 'restart') { serverRestarting = true; netBox('🔧 The game is updating to a new version. This round can’t continue. Back in about a minute!', false); return; }
  if (e.kind === 'toast') {
    if (!(e.private && snap?.tutorial) || e.refuse) toast(e.text, e.cls || '', { tip: !!e.private && !e.again }); // `again`: an answer to what you just tried (a refused meeting): always shown
    if (e.refuse) { scene.shake(0.18, 0.18); sfx('warn'); buzz([30, 40, 30]); } // a "no" to what you just tried (no boxes with a piece on the dolly; no room to turn it)
  } // `again`: an answer to what you just tried (a refused meeting): always shown
  else if (e.kind === 'emote') { scene.emote(e.id, e.e); if (e.e.startsWith('+')) sfx('coin'); else sfx('blip'); if (e.id === myId) buzz(e.e.startsWith('+') ? 25 : 12); }
  else if (e.kind === 'crunch') {
    toast(e.text, 'crunch'); scene.shake(); sfx('crunch'); sfx('glass'); scene.crunchFx(); buzz(200);
    $('flash').classList.add('on'); setTimeout(() => $('flash').classList.remove('on'), 80);
  } else if (e.kind === 'meeting') { meetingInfo = e.proof || e.report || e.inspected ? { proof: e.proof, report: e.report, inspected: e.inspected || [], log: e.log || [] } : null; show($('role'), false); toast(`📣 ${e.caller} called a crew meeting!`); buzz([100, 60, 100]); }
  else if (e.kind === 'verdict') {
    centreMsg(e.text);
    sfx(e.guilty ? 'coin' : 'buzz');
    if (snap?.sab) toast(`📣 Meetings: the next one can be called in ${SAB.MEETING_COOLDOWN} s. An emergency meeting you use comes back ${SAB.EMERGENCY_RECHARGE_S} s later; proof or a breakage you can see calls one sooner.`, '', { tip: true });
  } else if (e.kind === 'end') {
    setTimeout(() => {
      const r = snap?.results, me = snap?.players.find(p => p.id === myId);
      const won = r && (r.sabotage ? (r.winners === 'saboteur') === !!myRole && !!r.winners : r.teams ? !!r.winTeam && me?.team === r.winTeam : r.winnerId === myId || (r.game === 'sabotage' && ((r.winners === 'crew' && r.saboteurId !== myId) || (r.winners === 'saboteur' && r.saboteurId === myId))));
      if (!(won || /Perfect load|Training complete/.test(r?.reason || ''))) sfx('lose'); else sfx('fanfare');
      if (won || /Perfect load|Training complete/.test(r?.reason || '')) { scene.confetti(me?.x ?? 11, me?.z ?? 0); buzz([30, 30, 30, 30, 80]); }
    }, 300);
  }
  else if (e.kind === 'role' && e.role) { // pack the house: one of five roles
    myRole = !!e.saboteur; myRoleName = e.role; myPartners = e.partners || [];
    scene.partners = new Set(myPartners);
    const partnerNames = myPartners.map(id => snap?.players.find(p => p.id === id)?.name).filter(Boolean);
    const CARD = {
      saboteur: ['🤫', 'You are a SABOTEUR', `Wreck the move without getting caught.${partnerNames.length ? ` Your partner: <b>${partnerNames.map(esc).join(', ')}</b>.` : ''} Press ${input.pad.connected ? 'RT' : keyName(input.binds.sabotage)} (or the Sabotage button) next to the flat boxes, a box, a dolly, a piece of furniture, the pad crate, a light switch or the truck. Anyone who sees you do it gets proof (press again to call it off). You win at 35% lost, or when you match the crew.`],
      foreman: ['📋', 'You are the FOREMAN', `You see every room\'s meter and hold two emergency meetings (each one you use comes back ${SAB.EMERGENCY_RECHARGE_S} s later). Pack the house, load the truck, and find the saboteurs.`],
      inspector: ['🔎', 'You are the INSPECTOR', `Press ${input.pad.connected ? 'RT' : keyName(input.binds.sabotage)} (or Inspect) next to a box, pile, dolly or piece of furniture: you'll see if it was tampered with and who last handled it.`],
      driver: ['🚚', 'You are the DRIVER', 'You see how safe the load is. Hold the action on the ramp to strap a wobbly stack down. The truck must leave at 70% safe or better.'],
      mover: ['🧰', 'You are a MOVER', `Pack the rooms (flat boxes by the truck), load everything, and watch for saboteurs. Pair up: it\'s faster, and it gives you an alibi. You hold one emergency meeting; it comes back ${SAB.EMERGENCY_RECHARGE_S} s after you use it.`],
    }[e.role] || ['🧰', 'You are CREW', ''];
    const r = $('role');
    r.className = myRole ? 'sab' : 'crew';
    r.innerHTML = `<div class="card"><div class="big-icon">${CARD[0]}</div><h2>${CARD[1]}</h2><p>${CARD[2]}</p></div>`;
    show(r); sfx(myRole ? 'buzz' : 'coin');
    setTimeout(() => show(r, false), 7000);
  }
  else if (e.kind === 'jobs') { myJobs = e.jobs || []; myMeet = e.meet || null; }
  else if (e.kind === 'kicked') { kickedNote = e.text; }
  else if (e.kind === 'friend') {
    const t = { sent: `📨 Friend request sent to ${e.name}`, friends: `🤝 You and ${e.name} are friends now!`, already: `${e.name} is already on your list`, invited: `📨 Invited ${e.name} to the crew`, noinvite: 'You can only invite friends', asked: e.text }[e.result];
    if (t) toast(t); loadSocial();
  }
  else if (e.kind === 'reward') { track('reward_earned'); sfx('fanfare'); rewardJustEarned = e; const el = $('res-reward'); if (el) { el.innerHTML = `<span class="stamp">Real-world employee benefit unlocked</span><b>${esc(e.offer)}</b><small>${esc(e.area)}</small><button class="stamp-btn" id="btn-claim-res">Claim reward</button>`; show(el, true); } }
  else if (e.kind === 'hold') { myHold = e.secs > 0 ? { secs: e.secs, done: 0, last: performance.now() } : null; }
  else if (e.kind === 'proof') { myMeet = { ...(myMeet || { left: 0, backIn: 0 }), proof: true }; toast(e.text, 'help'); buzz([60, 40, 60]); sfx('coin'); }
  else if (e.kind === 'inspect') { toast(`🔎 ${e.label === 'pile' ? 'Spilled box' : (ITEM_TYPES[e.label]?.label || 'It')}: ${e.tampered ? `TAMPERED (${{ cut: 'cut tape', weak: 'weakened box', mislabel: 'switched label, put right', loose: 'loosened wheel', snag: 'snagged pads' }[e.what] || e.what})` : 'looks fine'}${e.lastHandlers.length ? ` · last handled by ${e.lastHandlers.join(', ')}` : ''}`, e.tampered ? 'crunch' : ''); }
  else if (e.kind === 'role') {
    myRole = !!e.saboteur;
    const r = $('role');
    r.className = myRole ? 'sab' : 'crew';
    r.innerHTML = myRole
      ? '<div class="card"><div class="big-icon">🕵️</div><h2>You are the SABOTEUR</h2><p>Keep the crew from packing a perfect load. Hold the action on desks and tables to jam their bolts, and crush boxes when nobody is looking. Don’t get voted out.</p></div>'
      : '<div class="card"><div class="big-icon">🧰</div><h2>You are CREW</h2><p>Pack the truck perfectly before time runs out. Someone on this crew is a saboteur. Watch for crunches and call a meeting to vote them out.</p></div>';
    show(r); sfx(myRole ? 'buzz' : 'coin');
    setTimeout(() => show(r, false), 5000);
  }
  else if (e.kind === 'tutorial') {
    sfx(e.done ? 'fanfare' : 'coin');
    if (e.done) { try { localStorage.setItem('sm_trained', '1'); } catch {} track('tutorial_done'); }
  }
  else if (e.kind === 'driveoff') {
    scene.startDriveOff(e.damaged.map(d => d.id)); sfx('shutter'); setTimeout(() => sfx('engine'), 1900);
    const d = $('drive');
    $('drive-body').innerHTML = '<span class="fine">Closing the shutter…</span>';
    show(d);
    setTimeout(() => {
      $('drive-body').innerHTML = `<div class="safety" style="color:${e.safety >= 90 ? 'var(--accent2)' : e.safety >= 70 ? 'var(--warn)' : 'var(--danger)'}">${e.safety}% safe${assistOn() ? (e.safety >= 90 ? ' · ✔ Great' : e.safety >= 70 ? ' · ⚠ OK' : ' · ✖ Risky') : ''}</div>`
        + (e.damaged.length ? e.damaged.map(x => `<div class="dmg">💥 ${esc(x.name)} ${esc(x.reason)}${x.by ? ` (−pts for ${esc(x.by)})` : ''}</div>`).join('') : '<div>Every piece arrived in one piece. Pro packing! ✨</div>');
      sfx(e.damaged.length ? 'crunch' : 'fanfare');
      if (e.damaged.length) { scene.shake(); try { navigator.vibrate?.(200); } catch {} }
    }, 2600);
  }
  else if (e.kind === 'go') { $('countdown').innerHTML = 'GO!'; pulse($('countdown'), 'beat'); show('countdown'); setTimeout(() => show('countdown', false), 600); sfx('go'); }
  else if (e.kind === 'help') {
    const at = scene.project({ x: e.x, z: e.z }); // upstairs: drawn over the ground floor, at that floor's height
    scene.ping(at.x, at.z, at.y || 0, at.fl || 0);
    if (e.id !== myId) { toast(e.text + (at.fl ? ` (floor ${at.fl + 1})` : ''), 'help'); sfx('alarm'); buzz([60, 40, 60]); }
    else toast('🆘 Help request sent to the crew');
    helpPings.push({ x: at.x, z: at.z, fl: at.fl || 0, t: performance.now() });
  }
  else if (e.kind === 'unload') {
    const isLocal = e.by === myId || couchRun?.slots.some(sl => sl.id === e.by);
    if (isLocal) showUnloadBadge(e.itemType, e.room);
  }
  else if (e.kind === 'downed') {
    const isMe = e.id === myId;
    toast(
      isMe
        ? `You are downed! A teammate can hold still beside you (${RULES.REVIVE_SECONDS}s) to revive.`
        : `${e.name || 'A teammate'} is downed! Hold still beside them (${RULES.REVIVE_SECONDS}s) to revive.`,
      'help',
    );
    sfx('warn');
    if (isMe) buzz([80, 40, 80]);
  }
  else if (e.kind === 'revived') {
    const isMe = e.id === myId;
    toast(
      isMe
        ? `${e.byName || 'A teammate'} revived you! Back in action.`
        : `${e.byName || 'A teammate'} revived ${e.name || 'a crewmate'}!`,
      'help',
    );
    sfx('coin');
    if (isMe) buzz([30, 30, 60]);
  }
  else if (e.kind === 'block_ack') {
    if (Array.isArray(e.blockedIds)) {
      blockedPlayerIds.clear();
      for (const id of e.blockedIds) blockedPlayerIds.add(id);
    } else if (e.targetId) {
      if (e.blocked) blockedPlayerIds.add(e.targetId);
      else blockedPlayerIds.delete(e.targetId);
    }
    if (e.blocked && e.targetId) scene.clearChatBubble?.(e.targetId);
    syncBlockedButtons();
    const who = snap?.players.find(p => p.id === e.targetId)?.name || 'Player';
    toast(e.blocked ? `Blocked ${who} for this session.` : `Unblocked ${who}.`);
  }
  else if (e.kind === 'report_ack') {
    const who = snap?.players.find(p => p.id === e.targetId)?.name || 'Player';
    const why = REPORT_LABELS[e.reason] || e.reason || 'Other';
    toast(`Report received for ${who} (${why}).`);
  }
}
const helpPings = [];

// ---------- meeting ----------
function renderMeeting(s, me) {
  const m = s.meeting;
  if (!m) return;
  const caller = s.players.find(p => p.id === m.callerId);
  const locked = m.voted.includes(myId); // submitted: final
  const canVote = me && !me.out && !me.spectator && !locked;
  $('meeting-sub').textContent = s.sab
    ? `${caller?.name || 'Someone'} called a meeting. Who is a saboteur? Pick a mover, then submit. Vote wrong and an innocent mover becomes a ghost (no votes, no meetings).`
    : s.game === 'sabotage'
    ? `${caller?.name || 'Someone'} called a meeting. Who is the saboteur? Pick a mover, then submit. Vote wrong and an innocent mover leaves the truck.`
    : `${caller?.name || 'Someone'} heard a crunch. Who broke it? Talk it out, pick a mover, then submit. Wrong call = the caller takes the hit.`;
  $('meeting-timer').textContent = m.timeLeft;
  const ev = meetingInfo, evHtml = !s.sab || !ev ? '' : [
    ev.proof ? `<div class="ev proof">📸 <b>${esc(ev.proof.witness)}</b> saw <b>${esc(ev.proof.saboteur)}</b> ${esc({ weaken: 'weaken the flat boxes', cutTape: 'cut the tape on a box', mislabel: 'switch a box\'s label', loosen: 'loosen a dolly wheel', snag: 'snag the pads on a piece', stashPads: 'stash the moving pads', lightsOut: 'turn the lights out', pullTruck: 'pull a piece out of the truck' }[ev.proof.action] || ev.proof.action)}</div>` : '',
    ev.report ? '<div class="ev">💥 A breakage was reported.</div>' : '',
    ...(ev.inspected || []).map(r => `<div class="ev">🔎 ${esc(r.by)} inspected a ${esc(ITEM_TYPES[r.label]?.label?.toLowerCase() || r.label)}: ${r.tampered ? '<b>tampered</b>' : 'fine'}${r.lastHandlers.length ? ` · last handled by ${r.lastHandlers.map(esc).join(', ')}` : ''}</div>`),
    ev.log?.length ? `<details class="ev log"><summary>Work log</summary><ul>${ev.log.map(l => `<li>${esc(l.text)}</li>`).join('')}</ul></details>` : '',
  ].join('');
  if ($('meeting-evidence').dataset.html !== evHtml) { $('meeting-evidence').dataset.html = evHtml; $('meeting-evidence').innerHTML = evHtml; }
  // narrow screens: an open chat sits over the bottom of the screen, so keep the vote buttons above it
  const chatH = innerWidth < 760 && getComputedStyle($('chat')).display !== 'none' ? $('chat').offsetHeight : 0;
  const pad = chatH ? `${chatH + 16}px` : '';
  if ($('meeting').style.paddingBottom !== pad) $('meeting').style.paddingBottom = pad;
  if (couchRun) { renderCouchMeeting(s); return; } // couch crews vote on their own pane, each with their own controller
  const key = JSON.stringify([m.voted, myVote, canVote, s.players.map(p => p.id + p.out)]);
  if ($('vote-grid').dataset.key === key) return;
  $('vote-grid').dataset.key = key;
  $('vote-grid').innerHTML = s.players.filter(p => !p.spectator).map(p => `
    <button class="vote ${myVote === p.id ? 'picked' : ''} ${m.voted.includes(p.id) ? 'voted' : ''}" data-id="${p.id}" ${!canVote || p.out ? 'disabled' : ''} aria-pressed="${myVote === p.id}">
      ${portrait(p.char)}<div><div><b>${esc(p.name)}</b>${p.id === myId ? ' (you)' : ''}</div><div class="sub">${p.out ? 'off the truck' : `${p.score} pts · ${p.strikes} strike${p.strikes === 1 ? '' : 's'}`}</div></div>
      <span class="vst">${myVote === p.id ? (locked ? 'Your vote' : 'Picked') : m.voted.includes(p.id) ? 'Has voted' : ''}</span>
    </button>`).join('');
  const skip = $('btn-skip'), go = $('btn-vote'), name = s.players.find(p => p.id === myVote)?.name;
  skip.disabled = !canVote; skip.setAttribute('aria-pressed', String(myVote === 'skip'));
  go.disabled = !canVote || !myVote;
  go.textContent = locked ? (myVote === 'skip' ? 'Skipped. Waiting for the crew' : `Voted ${name || ''}. Waiting for the crew`)
    : !canVote ? 'You can’t vote' : !myVote ? 'Pick someone' : myVote === 'skip' ? 'Submit: skip' : `Submit vote: ${name}`;
}
// tap a mover (or Skip) to pick; tap again to un-pick; change your mind as often as you like until you press Submit
function pickVote(id) { myVote = myVote === id ? null : id; sfx('blip'); if (snap) renderMeeting(snap, meNow()); }
$('vote-grid').addEventListener('click', (e) => {
  const b = e.target.closest('.vote');
  if (!b || b.disabled || !room) return;
  pickVote(b.dataset.id);
});
$('btn-skip').onclick = () => { if (room && !$('btn-skip').disabled) pickVote('skip'); };
$('btn-vote').onclick = () => { if (room && myVote && !$('btn-vote').disabled) { room.send('vote', { target: myVote }); sfx('tick'); } };

// ---------- chat (preset quick-chat + 3D proximity bubbles; no persistent log or free typing) ----------
function onChat(c) {
  if (!c?.text) return;
  if (c.fromId && blockedPlayerIds.has(c.fromId)) return;
  if (c.fromId) scene.showChatBubble(c.fromId, c.text, 3500);
  if (c.system) toast(c.text);
  else if (c.meeting && c.from) toast(`${c.from}: ${c.text}`);
}
function focusChat() {
  const box = $('chat');
  if (!box || box.classList.contains('hidden')) return;
  if (snap?.phase === 'playing') {
    const collapsed = box.classList.toggle('collapsed');
    if (!collapsed) $('quickchat').querySelector('button')?.focus();
  } else {
    box.classList.remove('collapsed');
    $('quickchat').querySelector('button')?.focus();
  }
}

// ---------- results ----------
function renderResults(s, me) {
  const r = s.results;
  if (!r) return;
  const key = JSON.stringify(r) + s.hostId + s.players.map(p => p.id + p.ready).join();
  if ($('results').dataset.key === key) return;
  $('results').dataset.key = key;
  $('res-reason').textContent = tr(r.reason);
  setText('res-invoice', `Moving invoice · Job ${s.level?.code || (s.level?.daily ? 'Daily ' + s.level.daily : 'Training')} · ${s.level?.name || ''}`);
  show('res-guest', !testMode && !gate?.token);
  show('btn-res-rewards', !testMode);
  show('btn-share-res', !testMode);
  clearTimeout(ratingTimer);
  if (testMode) {
    const count = couchRun ? 1 + couchRun.slots.filter(sl => sl.id).length : 1;
    const faces = [[1, String.fromCodePoint(0x1F600), 'Good'], [0, String.fromCodePoint(0x1F610), 'Okay'], [-1, String.fromCodePoint(0x1F61E), 'Bad']];
    const box = $('res-ratings');
    const rateHtml = Array.from({ length: count }, (_, i) => {
      const p = i + 1;
      return `<div class="test-rate" data-rate-row="${p}"><b>Player ${p}</b><div class="test-rate-btns">${faces.map(([v, face, lbl]) => `<button type="button" data-rate-p="${p}" data-rate-v="${v}" aria-label="Player ${p}: ${lbl}" aria-pressed="false">${face}</button>`).join('')}</div></div>`;
    }).join('');
    box.innerHTML = rateHtml;
    show('res-ratings', true);
    ratingTimer = setTimeout(() => show('res-ratings', false), 15000);
  } else {
    show('res-ratings', false);
    $('res-ratings').innerHTML = '';
  }
  show('res-replay', replay.frames.length > 1);
  $('replay-seek').max = String(Math.max(0, replay.frames.length - 1));
  const moments = $('replay-moments');
  moments.replaceChildren();
  const milestones = [
    ['replay.firstLoad', 'First load', replay.frames.findIndex(frame => frame.players.some(p => p.id === myId && p.loaded > 0))],
    ['replay.peak', 'Personal best in this round', replay.frames.reduce((best, frame, index, frames) => {
      const score = frame.players.find(p => p.id === myId)?.score ?? -Infinity;
      const high = frames[best]?.players.find(p => p.id === myId)?.score ?? -Infinity;
      return best < 0 || score > high ? index : best;
    }, -1)],
  ];
  for (const [id, label, index] of milestones) {
    if (index < 0 || replay.frames.length < 2) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = t(id, label);
    button.onclick = () => { stopReplay(); $('replay-seek').value = String(index); paintReplay(); };
    moments.append(button);
  }
  show('btn-tocrew', s.hostId === myId && !s.quick && !s.daily);
  if (r.game === 'sabotage') myRole = null; myHold = null;
  const w = r.players.find(p => p.id === r.winnerId), live0 = new Map(s.players.map(p => [p.id, p]));
  setHTML('res-sab', '');
  if (r.sabotage) { // pack the house
    const sb = r.sabotage, mineSab = sb.saboteurs.some(x => x.id === myId);
    $('res-winner').innerHTML = `<div class="outcome ${r.winners}">${r.winners === 'crew' ? t('r.crewwins', '🧰 CREW WINS') : t('r.sabwin', '🤫 SABOTEURS WIN')}</div>`;
    setHTML('res-sab', `<div class="sab-lines"><span>💥 Lost <b>${sb.lostPct}%</b> <small>(saboteurs win at ${sb.lossLine}%)</small></span><span>🚚 Safety <b>${sb.safety}%</b> <small>(needs ${sb.safetyLine}%)</small></span></div>`
      + `<div class="sab-who">The saboteurs: ${sb.saboteurs.map(x => `${portrait(x.char)}<b>${esc(x.name)}${x.id === myId ? ' (you)' : ''}</b>`).join(' ')}${mineSab ? '' : ''}</div>`
      + (sb.log.length ? `<details class="sab-log"><summary>What they did (${sb.log.length})</summary><ul>${sb.log.map(l => `<li>${Math.floor(l.at / 60)}:${String(l.at % 60).padStart(2, '0')} ${esc(l.text)}</li>`).join('')}</ul></details>` : ''));
  } else if (r.game === 'sabotage') {
    const sp = r.players.find(p => p.id === r.saboteurId);
    $('res-winner').innerHTML = `<div class="outcome ${r.winners}">${r.winners === 'crew' ? '🧰 CREW WINS' : '🕵️ SABOTEUR WINS'}</div>`
      + (sp ? `${portrait(sp.char)}<div class="w">The saboteur was ${esc(sp.name)}${sp.id === myId ? ' (you!)' : ''}</div>` : '')
      + `<div class="team">Final crew score: ${r.crewScore}</div>`;
  } else if (r.teams) {
    const mine = live0.get(myId)?.team;
    $('res-winner').innerHTML = (r.winTeam ? `<div class="outcome team-win" style="--tc:${TEAM_COLORS[r.winTeam - 1]}">${TEAM_NAMES[r.winTeam - 1].toUpperCase()} TEAM WINS${mine === r.winTeam ? ' 🎉' : ''}</div>` : '<div class="outcome">IT’S A TIE</div>')
      + `<div class="team">${r.teams.map(t => `${teamChip(t.t)} <b>${t.score}</b>`).join(' · ')}</div>`
      + (w ? `<div class="w">Top mover: ${esc(w.name)}${w.id === myId ? ' (you)' : ''}</div>` : '');
  } else
  $('res-winner').innerHTML = w ? `<div class="w">${esc(w.name)}${w.id === myId ? ' (you)' : ''} is Mover of the Day</div>` : '<div class="w">Nobody stayed on the truck.</div>';
  // podium: every mover with name on top, place, points, crown for the winner, ✅ when ready to restart
  const live = new Map(s.players.map(p => [p.id, p]));
  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
  // ranked list: place, mover, what they did, points; status in words
  $('res-podium').innerHTML = '<ol class="rank-list">' + r.players.map((p, i) => {
    const t = r.tally?.[p.id], rd = live.get(p.id)?.ready;
    const what = [t ? `${t.pieces} piece${t.pieces === 1 ? '' : 's'} loaded` : null, t?.placement ? `packing ${t.placement > 0 ? '+' : ''}${t.placement}` : null, p.out ? 'off the truck' : null, rd ? 'ready to restart' : null].filter(Boolean).join(' · ');
    return `<li class="${p.id === myId ? 'me' : ''} ${p.out ? 'out' : ''} ${p.id === r.winnerId ? 'win' : ''}">
      <span class="rk">${ordinal(i + 1)}</span><span class="rk-pic">${portrait(p.char)}</span>
      <span class="rk-who"><b>${esc(p.name)}${p.id === myId ? ' <small>(you)</small>' : ''}${p.bot ? ' <small>AI</small>' : ''} ${teamChip(live.get(p.id)?.team)}</b>${what ? `<small>${what}</small>` : ''}</span>
      <span class="rk-pts"><b>${p.score}</b><small>points${r.xp?.[p.id] != null && p.id === myId ? ` · +${r.xp[p.id]} XP` : ''}</small></span></li>`;
  }).join('') + '</ol>';
  const humans = s.players.filter(p => !p.bot && !p.away);
  const readyN = humans.filter(p => p.ready).length;
  const meReady = !!live.get(myId)?.ready;
  const rm = rematchText({ daily: s.level?.daily, ready: meReady, humans: humans.length, readyN });
  $('btn-ready').textContent = tr(rm.button);
  $('btn-ready').classList.toggle('on', meReady);
  $('res-table') && ($('res-table').innerHTML = r.players.map((p, i) => `
    <div class="res-row ${p.out ? 'out' : ''} ${p.id === myId ? 'me' : ''}"><span>#${i + 1}</span>${portrait(p.char)}<span><b>${esc(p.name)}</b>${p.id === myId ? ' (you)' : ''}${p.bot ? '<span class="tag-bot">AI</span>' : ''}${p.out ? ' · off the truck' : ''}<br><small>${p.loaded} loaded · ${p.breaks} broken · ${p.strikes} strike${p.strikes === 1 ? '' : 's'}</small></span><span class="s">${p.score}</span><span></span></div>`).join('') +
    `<div class="team">🚚 Team truck value: ${r.teamTotal} pts · ${r.loadedCount}/${r.totalItems} items loaded · ${r.broken} broken${r.difficulty ? ` · AI: ${r.difficulty}` : ''}</div>`);
  $('res-awards').innerHTML = (r.awards || []).filter(a => a.value > 0).map(a => `<div class="award">${a.title}: <b>${esc(a.name)}</b> (${a.value})</div>`).join('');
  $('res-drive').innerHTML = (r.driveoff ? `Drive-off safety <b>${r.driveoff.safety}%</b> <small>(how much of the load arrived without shifting)</small>${r.driveoff.lost.length ? ' · ' + r.driveoff.lost.map(l => `${esc(l.name)} −${l.amt}`).join(', ') : ''}` : '')
    + (r.tally?.[myId] ? (() => { const t = r.tally[myId]; const ln = (lbl, v, cls = '') => `<div class="ln ${v < 0 ? 'neg' : ''} ${cls}"><span>${lbl}</span><span>${v > 0 && cls !== 'tot' ? '+' : ''}${v}</span></div>`;
        return `<div class="tally"><h4>Your load report</h4>${ln(`${t.pieces} piece${t.pieces === 1 ? '' : 's'} in the truck`, t.base)}${t.condition ? ln('Condition (rot, scuffs)', t.condition) : ''}${t.placement ? ln('Placement (support, heavy low, fragile on top)', t.placement) : ''}${t.damage ? ln('Damaged on the drive', t.damage) : ''}${ln('Load total', t.final, 'tot')}</div>`; })() : '');
  $('res-board').innerHTML = '';
  if (s.daily) renderBoard($('res-board'), s.daily, 10);
  const training = s.level?.tutorial;
  $('btn-again').textContent = tr('Play a real move against AI movers');
  $('res-truth').innerHTML = r.unresolved.length ? '🕵️ <b>The truth comes out…</b><br>' + r.unresolved.map(u => `${esc(u.culprits)} broke a ${esc(u.type.toLowerCase())} and got away with it.`).join('<br>') : '';
  // training: declared above
  show('btn-again', training);
  show($('btn-ready').parentElement, !training);
  $('res-wait').textContent = training ? '' : [tr(rm.votes), tr(s.quick ? 'Quick Play heads back to the lobby on its own in a few seconds.' : humans.length > 1 ? 'The next round starts when everyone wants a rematch.' : '')].filter(Boolean).join(' · ');
  $('res-wait').classList.toggle('votes', !!rm.votes);
}
$('btn-again').onclick = async () => {
  if (snap?.level?.tutorial) { const r = room; room = null; await r?.leave(true); connect(null, { solo: true, difficulty: 'easy' }); return; }
  room?.send('start');
};
$('btn-ready').onclick = () => { room?.send('ready'); track('rematch_selected'); sfx('blip'); };
$('btn-ready-lobby').onclick = () => { room?.send('ready'); sfx('blip'); };
// settings: newsletter on/off (opt-in) and the account line
async function syncSettings() {
  syncGameMenu();
  if (testMode) {
    show('settings', false); show('btn-signout', false); show('acct-line', false);
    if ($('settings')?.previousElementSibling) $('settings').previousElementSibling.hidden = true;
    if ($('acct-line')?.previousElementSibling) $('acct-line').previousElementSibling.hidden = true;
    if ($('acct-line')?.nextElementSibling) $('acct-line').nextElementSibling.hidden = true;
    return;
  }
  $('acct-line').textContent = gate ? `Clocked in as ${gate.name} (${gate.email}).` : 'Not clocked in on this device.';
  show('settings', !!gate?.token); show('btn-signout', !!gate);
  $('btn-signout').textContent = gate ? 'Switch employee' : '';
  if (!gate?.token) return;
  let known = true;
  try { const j = await (await fetch(`${httpBase}/api/prefs`, { headers: authHeaders() })).json(); known = j.marketing !== null; $('set-news').checked = !!j.marketing; } catch {}
  $('set-note').textContent = known ? 'Optional. Moving tips, special offers and company news from Starside. Your employee record works either way.'
    : 'Signed in on a new device: you can turn emails off here; turning them on sends a confirm link to your inbox.';
}
$('set-news').onchange = async () => {
  const on = $('set-news').checked;
  try {
    const r = await fetch(`${httpBase}/api/prefs`, { method: 'POST', headers: { 'content-type': 'application/json', ...authHeaders() }, body: JSON.stringify({ marketing: on }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 202) { $('set-news').checked = false; $('set-note').textContent = '📬 Check your inbox: tap the confirm link to turn emails back on.'; return; }
    if (!r.ok && j.error) { $('set-news').checked = !on; $('set-note').textContent = j.error; return; }
    if (r.ok && on) track('newsletter_opted_in');
    $('set-note').textContent = r.ok ? (on ? '✅ You’ll get moving tips and offers.' : '✅ Unsubscribed. No more emails.') : 'Could not save. Try again.';
  } catch { $('set-note').textContent = 'Could not save. Try again.'; }
};
$('res-ratings')?.addEventListener('click', (e) => {
  const b = e.target.closest('[data-rate-p]'); if (!b) return;
  const p = Number(b.dataset.rateP), v = Number(b.dataset.rateV);
  for (const sib of b.parentElement.children) sib.setAttribute('aria-pressed', String(sib === b));
  logInput(p, 'rating', 'round', v);
  flushTestLog();
  sfx('blip');
});
$('btn-newgame').onclick = () => leaveToMenu(true);
$('btn-tocrew').onclick = () => { track('rematch_selected'); room?.send('lobby'); sfx('blip'); }; // the crew stays together: back to the lobby to change the job
$('btn-res-clockin').onclick = () => leaveToMenu(false).then(() => openSheet('hire'));
$('btn-res-rewards').onclick = () => leaveToMenu(false).then(() => openSheet('rewards'));
document.addEventListener('click', (e) => { if (e.target.closest('#btn-claim-res')) leaveToMenu(false).then(() => openSheet('rewards')); });
$('btn-share-res').onclick = async () => {
  const r = snap?.results, me = r?.players.find(p => p.id === myId);
  const place = r ? r.players.findIndex(p => p.id === myId) + 1 : 0;
  const url0 = `${publicOrigin()}/${refTag ? `?ref=${refTag}` : ''}`;
  track('share_click');
  try {
    const st = await shareCard({ results: r, myId, level: snap?.level, daily: snap?.level?.daily, xp: r?.xp, tally: r?.tally }, url0, 'Think you can beat my move on Just Move It!');
    if (st !== 'cancelled') toast(st === 'downloaded' ? '🖼️ Result card saved to your downloads' : '📤 Shared');
    return;
  } catch { /* fall through to the text share */ }
  const text = me ? `I scored ${me.score} points${place ? ` (#${place} of ${r.players.length})` : ''} on a Just Move It! moving contract. Think you can beat it?` : 'Come move with me in Just Move It!';
  const url = `${publicOrigin()}/${refTag ? `?ref=${refTag}` : ''}`;
  track('share_click');
  try { if (navigator.share) await navigator.share({ title: 'Just Move It!', text, url }); else { await navigator.clipboard.writeText(`${text} ${url}`); toast('📋 Copied: paste it anywhere'); } } catch {}
};
async function leaveToMenu(askFeedback) {
  closeGameMenu(); couchStop(); clearUnloadBadge(); blockedPlayerIds.clear();
  scene.setLobbyAerialView(false);
  const r = room; room = null;
  clearRejoin(LS);
  await r?.leave(true).catch(() => {});
  snap = null; lastPhase = null;
  history.replaceState(null, '', location.pathname);
  for (const id of ['hud', 'controls', 'joyzone', 'chat', 'chat-toggle', 'lobby', 'meeting', 'results', 'drive', 'coach', 'train-done']) show(id, false);
  $('train-done').dataset.done = '';
  scene.resetDrive();
  route();
  if (!askFeedback) return;
  let asked = null; try { asked = localStorage.getItem('sm_fb_day'); } catch {}
  if (asked !== todayUTC()) show('feedback');
}

// ---------- in-game menu: resume, settings, quit ----------
// ---------- Settings → Controller: is one connected, what does the game see, and a Connect now button ----------
const BTN_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Home'];
const SONY_NAMES = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', '↑', '↓', '←', '→', 'PS'];
let padScan = { state: 'idle', until: 0 }, padMore = null, padBoxKey = '';
function renderPadBoxes() {
  const boxes = [...document.querySelectorAll('[data-padbox]')].filter(b => b.offsetParent !== null);
  if (!boxes.length) return;
  const g = activePad(), now = performance.now(), all = listPads();
  if (!g && padScan.state === 'scan' && now > padScan.until) padScan.state = 'miss';
  if (g && padScan.state !== 'idle') { padScan.state = 'idle'; toast('🎮 Controller connected.'); }
  if (padMore) { // "Connect another controller": done when the count goes up, or after 20 s
    if (all.length > padMore.base) { toast(`🎮 Controller ${all.length} connected.`); padMore = null; }
    else if (now > padMore.until) padMore = null;
  }
  const key = g ? `on:${all.map(p => p.index + p.id).join('|')}:${couch.pads.join(',')}:${padMore ? 1 : 0}:${!!room}` : padScan.state;
  if (key !== padBoxKey || boxes.some(b => !b.firstChild)) {
    padBoxKey = key;
    const row = (p) => {
      const at = couch.pads.indexOf(p.index);
      return `<li><span>🎮 ${esc(p.label)}${p.mapping === 'standard' ? '' : ' <small>(adapted layout)</small>'}</span>${at >= 0
        ? `<em class="pad-slot">Player ${at + 1}</em><button class="gm-btn" data-padleave="${p.index}">Remove</button>`
        : `<button class="gm-btn" data-padjoin="${p.index}">Add to couch co-op</button>`}</li>`;
    };
    const html = g
      ? `<p class="pad-state ok"><b>🎮 ${all.length > 1 ? `${all.length} controllers connected` : 'Controller connected'}</b><span>${all.length > 1 ? 'Add each one to couch co-op below (up to four players).' : esc(padLabel(g.id))}</span></p>
         <ul class="pad-list">${all.map(row).join('')}</ul>
         <p class="pad-live" aria-live="off">Press a button or move a stick to test it.</p>
         ${padMore ? '<p class="pad-state wait"><b>🔎 Looking for the next controller…</b><span>Press any button on it now (pair it by Bluetooth first if you haven\'t).</span></p>' : ''}
         <div class="pad-actions"><button class="gm-btn" data-padconnect>Connect another controller</button>${room ? '' : `<button class="gm-btn gm-primary" data-padcouch>${couch.count >= 2 ? `Start couch co-op · ${couch.count} players` : 'Set up couch co-op'}</button>`}</div>
         <p class="fine">Menus: d-pad or left stick to move, A (Cross) to select, B (Circle) to go back. In a round: left stick moves, A grabs.</p>`
      : padScan.state === 'scan'
        ? `<p class="pad-state wait"><b>🔎 Looking for a controller…</b><span>Press any button on it now.</span></p>
           <p class="fine">Using Bluetooth? Pair it in your computer's Bluetooth settings first (PlayStation controllers: hold <b>PS + Create</b> until the light bar flashes).</p>`
        : padScan.state === 'miss'
          ? `<p class="pad-state off"><b>No controller found</b><span>The browser can't see one yet.</span></p>
             <ul class="pad-tips"><li>Press a button on the controller while this tab is open (browsers hide controllers until you do).</li>
             <li>Make sure it is paired and shows as <i>Connected</i> in your computer's Bluetooth settings. Try removing it and pairing again.</li>
             <li>Close Steam, DS4Windows or other apps that take control of the controller.</li>
             <li>Use Chrome, Edge or Firefox and reload this page after connecting.</li></ul>
             <button class="gm-btn" data-padconnect>Try again</button>`
          : `<p class="pad-state off"><b>No controller connected</b><span>Plug one in or pair it by Bluetooth, then connect.</span></p>
             <button class="gm-btn" data-padconnect>Connect now</button>`;
    for (const b of boxes) b.innerHTML = html;
  }
  if (g) {
    const s = sample(g), names = isSony(g.id) ? SONY_NAMES : BTN_NAMES;
    const down = names.filter((_, i) => s.btn(i)), a = s.axes.map(v => v.toFixed(1));
    const stick = Math.hypot(s.axes[0], s.axes[1]) > 0.25 || Math.hypot(s.axes[2], s.axes[3]) > 0.25;
    const txt = down.length || stick ? `Pressed: ${down.join(' + ') || '—'}  ·  L stick ${a[0]}, ${a[1]}  ·  R stick ${a[2]}, ${a[3]}` : 'Press a button or move a stick to test it.';
    for (const b of boxes) { const l = b.querySelector('.pad-live'); if (l && l.textContent !== txt) l.textContent = txt; }
  }
}
document.addEventListener('click', (e) => {
  const t = e.target.closest?.('[data-padconnect], [data-padjoin], [data-padleave], [data-padcouch]'); if (!t) return;
  if (t.matches('[data-padconnect]')) {
    if (activePad()) padMore = { until: performance.now() + 20000, base: listPads().length };
    else padScan = { state: 'scan', until: performance.now() + 20000 };
  } else if (t.matches('[data-padjoin]')) { if (!couch.join(Number(t.dataset.padjoin))) toast(tr('The couch is full (four players).')); }
  else if (t.matches('[data-padleave]')) couch.leave(Number(t.dataset.padleave));
  else if (t.matches('[data-padcouch]')) { openSheet('couch'); return; }
  padBoxKey = ''; renderPadBoxes();
});
setInterval(renderPadBoxes, 150);
addEventListener('gamepadconnected', () => { padBoxKey = ''; });
addEventListener('gamepaddisconnected', () => { padBoxKey = ''; });

// controller in the menus: d-pad / stick moves a highlight, A selects, B goes back (only when the controller isn't driving a mover)
const padNav = new PadNav({
  active: () => !padCap.id && !(snap?.phase === 'playing' && !$('hud').classList.contains('hidden') && !menuOpen) && !(couchRun && ((snap?.phase === 'playing' && !menuOpen) || snap?.phase === 'meeting')), // split screen: the pause menu is Player 1's; a meeting has its own per-pane lists
  padFor: () => { const g = input.padIndex != null ? navigator.getGamepads?.()[input.padIndex] : activePad(); return g && g.connected ? g : null; },
  back: () => { if (closeLobbyOptions()) return true; for (const id of ['gm-resume', 'dispatch-cancel']) { const b = $(id); if (b && b.offsetParent !== null && !b.closest('.hidden')) { b.click(); return true; } } return false; },
});
padNav.start();
// a controller that was already on when the page loaded only shows up after a button press: attach it as soon as it does
setInterval(() => { if (!input.pad.connected && activePad()) { input.pad.connected = true; input.onPad?.(true); input.pollPad(); } }, 700);
let menuOpen = false;
const pref = (k, d) => { try { return localStorage.getItem('sm_' + k) ?? d; } catch { return d; } };
const savePref = (k, v) => { try { localStorage.setItem('sm_' + k, v); } catch {} };

// ---------- Crew Safety: in-game Report & Block (safe DOM APIs only) ----------
const blockedPlayerIds = new Set();
const REPORT_LABELS = {
  griefing: 'Griefing',
  harassment: 'Harassment',
  cheating: 'Cheating',
  inappropriate_name: 'Inappropriate name',
  other: 'Other',
};
function syncBlockedButtons() {
  for (const btn of document.querySelectorAll('.btn-block[data-block-id]')) {
    const blocked = blockedPlayerIds.has(btn.dataset.blockId);
    btn.classList.toggle('blocked', blocked);
    btn.setAttribute('aria-pressed', String(blocked));
    btn.textContent = blocked ? 'Blocked' : 'Block';
  }
}
function buildSafetyRows(container, others) {
  const key = others.map(p => `${p.id}:${p.name}`).join('|');
  if (container.dataset.key === key) {
    syncBlockedButtons();
    return;
  }
  container.dataset.key = key;
  const rows = others.map(p => {
    const row = document.createElement('div');
    row.className = 'report-block-row';
    row.dataset.playerId = p.id;
    const nameEl = document.createElement('span');
    nameEl.textContent = p.name;
    const actions = document.createElement('div');
    actions.className = 'report-block-actions';
    const select = document.createElement('select');
    select.className = 'gm-select';
    select.setAttribute('aria-label', `Report reason for ${p.name}`);
    for (const reason of REPORT_REASONS) {
      const opt = document.createElement('option');
      opt.value = reason;
      opt.textContent = REPORT_LABELS[reason] || reason;
      select.append(opt);
    }
    const reportBtn = document.createElement('button');
    reportBtn.type = 'button';
    reportBtn.className = 'btn-report';
    reportBtn.dataset.reportId = p.id;
    reportBtn.textContent = 'Report';
    const blockBtn = document.createElement('button');
    blockBtn.type = 'button';
    blockBtn.className = 'btn-block';
    blockBtn.dataset.blockId = p.id;
    const blocked = blockedPlayerIds.has(p.id);
    blockBtn.classList.toggle('blocked', blocked);
    blockBtn.setAttribute('aria-pressed', String(blocked));
    blockBtn.textContent = blocked ? 'Blocked' : 'Block';
    actions.append(select, reportBtn, blockBtn);
    row.append(nameEl, actions);
    return row;
  });
  container.replaceChildren(...rows);
}
function renderCrewSafety(s) {
  const others = (s?.players || []).filter(p => p.id !== myId && !p.bot && !p.local);
  for (const [secId, listId] of [['gm-safety', 'gm-safety-list'], ['lobby-safety', 'lobby-safety-list']]) {
    const sec = $(secId), list = $(listId);
    if (!sec || !list) continue;
    show(sec, !!room && others.length > 0);
    if (others.length > 0) buildSafetyRows(list, others);
    else { list.dataset.key = ''; list.replaceChildren(); }
  }
}
for (const listId of ['gm-safety-list', 'lobby-safety-list']) {
  $(listId)?.addEventListener('click', (e) => {
    if (!room) return;
    const blockBtn = e.target.closest('.btn-block[data-block-id]');
    if (blockBtn) {
      const targetId = blockBtn.dataset.blockId;
      room.send('block_player', { targetId, unblock: blockedPlayerIds.has(targetId) });
      sfx('blip');
      return;
    }
    const reportBtn = e.target.closest('.btn-report[data-report-id]');
    if (reportBtn && !reportBtn.disabled) {
      const targetId = reportBtn.dataset.reportId;
      const row = reportBtn.closest('.report-block-row');
      const reason = row?.querySelector('select')?.value || 'other';
      room.send('report_player', { targetId, reason });
      reportBtn.disabled = true;
      setTimeout(() => { reportBtn.disabled = false; }, 3200);
      sfx('blip');
    }
  });
}

// ---------- Per-player camera angle ('overhead' | 'ots') ----------
function getPlayerCamAngle(slot = 0) {
  const key = slot === 0 ? 'camAngle' : `camAngle_p${slot + 1}`;
  return pref(key, 'overhead') === 'ots' ? 'ots' : 'overhead';
}
function syncCamAngleButton() {
  const btn = $('btn-cam-angle');
  if (!btn) return;
  const isOts = getPlayerCamAngle(0) === 'ots';
  btn.setAttribute('aria-pressed', String(isOts));
  btn.classList.toggle('on', isOts);
  setText('cam-angle-label', isOts ? 'Cam: Shoulder' : 'Cam: Overhead');
}
function setPlayerCamAngle(mode, slot = 0, playerId = null) {
  const next = mode === 'ots' ? 'ots' : 'overhead';
  savePref(slot === 0 ? 'camAngle' : `camAngle_p${slot + 1}`, next);
  const pid = playerId ?? (slot === 0 ? myId : couchRun?.slots.find(s => s.slot === slot)?.id ?? null);
  if (slot === 0) scene.setCameraAngle(next);
  if (pid) scene.setCameraAngle(next, pid);
  if (slot === 0) {
    syncCamAngleButton();
    syncGameMenu();
  }
  if (couchRun && couchSplit()) couchPanes();
  return next;
}
function toggleCamAngle(slot = 0, playerId = null) {
  const next = getPlayerCamAngle(slot) === 'ots' ? 'overhead' : 'ots';
  setPlayerCamAngle(next, slot, playerId);
  sfx('blip');
  return next;
}
$('btn-cam-angle')?.addEventListener('click', () => toggleCamAngle(0));
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (input.capture || menuOpen || $('hud').classList.contains('hidden')) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  e.preventDefault();
  toggleCamAngle(0);
});

function applyPrefs() {
  scene.camZoom = { close: 0.8, normal: 1, far: 1.45 }[pref('cam', 'normal')] || 1;
  const camAngle = getPlayerCamAngle(0);
  scene.setCameraAngle(camAngle);
  if (myId) scene.setCameraAngle(camAngle, myId);
  syncCamAngleButton();
  const calm = reducedMotion(pref('motion', null), matchMedia('(prefers-reduced-motion: reduce)').matches);
  document.documentElement.classList.toggle('calm', calm); // reduced motion: short fades instead of slides and wobbles
  scene.noShake = calm || pref('shake', 'on') === 'off';
  scene.calm = calm; // no walking bounce, truck jitter or big particle bursts
  const cb = setColourAssist(normCb(pref('cb', 'off')));
  if (scene.pal !== cb) { scene.setPalette(cb); $('lobby').dataset.key = ''; renderKeyHelp?.(); }
  setTextSize(normText(pref('text', 'normal')));
  document.documentElement.toggleAttribute('data-contrast', pref('contrast', 'off') === 'on');
  input.stickyHold = pref('stickyhold', 'off') === 'on';
  scene.showArrow = pref('arrow', 'on') !== 'off';
  if (scene.quality !== pref('gfx', 'auto')) scene.setQuality(pref('gfx', 'auto'));
}
function syncGameMenu() {
  const val = { contrast: pref('contrast', 'off'), stickyhold: pref('stickyhold', 'off'), sound: isMuted() ? 'off' : 'on', music: isMusicOn() ? 'on' : 'off', cam: pref('cam', 'normal'), camAngle: getPlayerCamAngle(0), shake: pref('shake', 'on'), gfx: pref('gfx', 'auto'), arrow: pref('arrow', 'on'), text: normText(pref('text', 'normal')), motion: reducedMotion(pref('motion', null), matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'on' : 'off' };
  for (const seg of document.querySelectorAll('.gm-seg')) for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.v === val[seg.dataset.set]));
  for (const sel of document.querySelectorAll('select[data-pref]')) sel.value = normCb(pref(sel.dataset.pref, 'off'));
}
function openGameMenu() {
  if (menuOpen) return;
  menuOpen = true; input.enabled = false; musicDuck(true); sfx('open');
  syncGameMenu(); renderCrewSafety(snap); show('gm-confirm', false); show('game-menu');
  $('hud-menu').setAttribute('aria-expanded', 'true');
  $('gm-resume').focus();
}
function closeGameMenu() {
  if (!menuOpen) return;
  input.capture = null;
  menuOpen = false; input.enabled = snap?.phase !== 'meeting'; musicDuck(false); sfx('close');
  show('game-menu', false);
  $('hud-menu').setAttribute('aria-expanded', 'false');
}
$('hud-menu').onclick = () => (menuOpen ? closeGameMenu() : openGameMenu());
$('gm-resume').onclick = closeGameMenu;
$('game-menu').addEventListener('click', (e) => { if (e.target.id === 'game-menu') closeGameMenu(); }); // tap outside the sheet
function syncVolumes() {
  const volumes = getVolumes();
  for (const slider of document.querySelectorAll('input.vol')) {
    slider.value = Math.round(volumes[slider.dataset.vol] * 100);
    slider.style.setProperty('--volume-percent', `${slider.value}%`);
  }
}
for (const r of document.querySelectorAll('input.vol')) { r.addEventListener('input', () => { setVolume(r.dataset.vol, r.value / 100); syncVolumes(); }); r.addEventListener('change', () => sfx('blip')); }
for (const seg of document.querySelectorAll('.gm-seg')) seg.addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const k = seg.dataset.set, v = b.dataset.v;
  if (k === 'sound') { setMuted(v === 'off'); syncSound(); }
  else if (k === 'music') { setMusic(v === 'on'); syncMusic(); }
  else if (k === 'camAngle') { setPlayerCamAngle(v, 0); return; }
  else { savePref(k, v); applyPrefs(); }
  syncGameMenu();
});
for (const sel of document.querySelectorAll('select[data-pref]')) sel.addEventListener('change', () => { savePref(sel.dataset.pref, sel.value); applyPrefs(); syncGameMenu(); sfx('blip'); });
$('gm-quit').onclick = () => { show('gm-confirm'); $('gm-quit-no').focus(); };
$('gm-quit-no').onclick = () => { show('gm-confirm', false); $('gm-quit').focus(); };
$('gm-quit-yes').onclick = () => leaveToMenu(false);
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || $('hud').classList.contains('hidden') || input.capture) return;
  if (document.activeElement?.tagName === 'INPUT') return; // chat box handles its own Escape
  e.preventDefault();
  menuOpen ? closeGameMenu() : openGameMenu();
});
applyPrefs(); syncGameMenu(); syncVolumes();
// language: a Settings select (sheet and in-game menu); static text re-renders at once, dynamic text on the next snapshot
for (const sel of document.querySelectorAll('select[data-lang-select]')) sel.addEventListener('change', () => { setLang(sel.value); sfx('blip'); });
onLang(() => {
  try {
    renderContracts(); renderQuickSummary(); renderBadge(); renderRejoin(); $('btn-copy').textContent = t('m.copyinvite', 'Copy invite link'); $('gate-submit').textContent = t($('gate-code-row').classList.contains('hidden') ? 'clock_in' : 'gate.check', 'Clock in');
    if (sheetOpen) $('sheet-title').textContent = sheetTitle(sheetOpen);
    if (lockerIsOpen()) { renderLocker(); renderPatches(); }
    if (snap && room) { if (snap.phase === 'lobby') renderLobby(snap, meNow()); }
    renderKeyHelp?.(); renderPadList?.();
  } catch (e) { console.warn('i18n redraw', e.message); }
});
applyDom(document);

// ---------- controls: keyboard keys (movement is always W A S D / arrows) + controller ----------
function renderContextKeys(s, me) {
  const bar = $('keyhelp');
  show(bar, !isTouch && s?.phase === 'playing' && !!me && !s.level?.tutorial && !me.out && !me.spectator && !me.ghost);
  if (bar.classList.contains('hidden')) return;
  const pad = input.pad.connected;
  const key = id => pad ? padName(input.padMap[id]) : keyName(input.binds[id]);
  const hints = me.loadMode
    ? [[key('action'), t('hint.place', 'Place')], [key('rotate'), t('rotate', 'Rotate')], [key('flip'), t('flip', 'Flip')], [key('dash'), t('hint.back', 'Back')]]
    : [[pad ? 'Left stick' : 'WASD', t('hint.move', 'Move')], [key('action'), me.carry ? t('hint.drop', 'Set down') : t('hint.grab', 'Grab nearby item')], ...(pad ? [] : [[key('chat'), t('chat', 'Chat')]])];
  const html = hints.map(([button, label]) => `<span><kbd>${esc(button)}</kbd> ${esc(label)}</span>`).join('');
  if (bar.innerHTML !== html) bar.innerHTML = html;
}
function renderKeyHelp() {
  renderContextKeys(snap, snap?.players.find(p => p.id === myId));
  $('hud-callout').innerHTML = `📣 CALL OUT <kbd>${esc(keyName(input.binds.callout))}</kbd>`;
  $('hud-help').innerHTML = `🆘 NEED A HAND <kbd>${esc(keyName(input.binds.help))}</kbd>`;
  $('gm-keys').innerHTML = ACTIONS.map(a => `<li><span>${a.label}</span><span class="gm-key"><kbd>${esc(keyName(input.binds[a.id]))}</kbd>${a.id in input.padMap ? `<small>🎮 ${esc(padName(input.padMap[a.id]))}</small>` : ''}<button class="gm-change" data-act="${a.id}">Change</button></span></li>`).join('');
}
$('gm-keys').addEventListener('click', (e) => {
  const b = e.target.closest('.gm-change'); if (!b) return;
  const id = b.dataset.act;
  b.textContent = 'Press a key…'; b.setAttribute('aria-pressed', 'true');
  $('gm-keynote').textContent = 'Press the key you want (Esc to cancel).';
  input.capture = (code) => {
    if (code === 'Escape') { input.capture = null; $('gm-keynote').textContent = 'Kept the old key.'; renderKeyHelp(); return; }
    const r = input.rebind(id, code);
    if (!r.ok) { $('gm-keynote').textContent = r.why; return; } // keep listening
    input.capture = null;
    const lbl = ACTIONS.find(a => a.id === id).label;
    $('gm-keynote').textContent = r.swapped ? `${lbl}: ${keyName(code)}. ${ACTIONS.find(a => a.id === r.swapped).label} moved to ${keyName(input.binds[r.swapped])}.` : `${lbl}: ${keyName(code)}.`;
    renderKeyHelp();
  };
});
$('gm-keys-reset').onclick = () => { input.resetBinds(); input.capture = null; $('gm-keynote').textContent = 'Keys back to the defaults.'; renderKeyHelp(); };
renderKeyHelp();

// ---------- controller buttons: pick a button for each in-round action ----------
// "Change", press the new button, press it again to confirm (a different button changes the pick; Esc, the Cancel button or 10 s of nothing cancels).
// The menu navigation (PadNav) is paused while this listens, and stays paused until every button is let go, so A/B never act twice.
const padCap = { id: null, cand: null, deadline: 0, raf: null, prev: [], releasing: false };
function renderPadList() {
  const m = input.padMap;
  $('gm-pad').innerHTML = PAD_ACTIONS.map(a => {
    const on = padCap.id === a.id && !padCap.releasing;
    return `<li><span>${a.label}</span><span class="gm-key"><kbd>${on && padCap.cand != null ? esc(padName(padCap.cand)) + '?' : esc(padName(m[a.id]))}</kbd><button class="gm-change" data-pact="${a.id}" aria-pressed="${on}">${on ? (padCap.cand != null ? 'Press again' : 'Press a button…') : 'Change'}</button></span></li>`;
  }).join('');
}
function padCapEnd(note) {
  padCap.releasing = true; padCap.cand = null; input.padCapture = false;
  if (note != null) $('gm-padnote').textContent = note;
  renderPadList(); renderKeyHelp();
}
function padCapTick() {
  if (!padCap.id) return;
  const gp = input.firstPad(), sm = gp && sample(gp);
  if (padCap.releasing) { // wait until the controller is idle, then give the menus back to A / B
    if (!sm || !pressedAssignable({ btn: sm.btn }, []) && !sm.btn(12) && !sm.btn(13) && !sm.btn(14) && !sm.btn(15)) { padCap.id = null; padCap.releasing = false; return; }
    padCap.raf = requestAnimationFrame(padCapTick); return;
  }
  if (performance.now() > padCap.deadline) { padCapEnd('Kept the old button.'); padCap.raf = requestAnimationFrame(padCapTick); return; }
  const hit = sm ? pressedAssignable(sm, padCap.prev) : null;
  padCap.prev = sm ? Array.from({ length: 16 }, (_, i) => sm.btn(i)) : [];
  if (hit != null) {
    padCap.deadline = performance.now() + 10000;
    if (padCap.cand === hit) { // confirmed
      const r = input.rebindPad(padCap.id, hit), lbl = PAD_ACTIONS.find(a => a.id === padCap.id).label;
      padCapEnd(r.swapped ? `${lbl}: ${padName(hit)}. ${PAD_ACTIONS.find(a => a.id === r.swapped).label} moved to ${padName(input.padMap[r.swapped])}.` : `${lbl}: ${padName(hit)}.`);
      padCap.raf = requestAnimationFrame(padCapTick); return;
    }
    padCap.cand = hit; $('gm-padnote').textContent = `Use ${padName(hit)}? Press ${padName(hit)} again to confirm, or press another button.`; renderPadList();
  }
  padCap.raf = requestAnimationFrame(padCapTick);
}
$('gm-pad').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pact]'); if (!b) return;
  if (padCap.id) { if (padCap.releasing) return; padCapEnd('Kept the old button.'); if (padCap.id === b.dataset.pact) { return; } }
  if (!activePad()) { $('gm-padnote').textContent = 'No controller found. Plug one in or pair it, then press any button on it and try again.'; return; }
  padCap.id = b.dataset.pact; padCap.cand = null; padCap.releasing = false; padCap.deadline = performance.now() + 10000; padCap.prev = [];
  const sm = sample(input.firstPad()); if (sm) padCap.prev = Array.from({ length: 16 }, (_, i) => sm.btn(i)); // a button already held doesn't count
  input.padCapture = true;
  $('gm-padnote').textContent = 'Press the button you want. Esc cancels.';
  renderPadList();
  cancelAnimationFrame(padCap.raf); padCap.raf = requestAnimationFrame(padCapTick);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && padCap.id && !padCap.releasing) { e.stopImmediatePropagation(); padCapEnd('Kept the old button.'); } }, true);
$('gm-pad-reset').onclick = () => { if (padCap.id && !padCap.releasing) padCapEnd(); input.resetPad(); $('gm-padnote').textContent = 'Controller buttons back to the defaults.'; renderPadList(); renderKeyHelp(); };
renderPadList();
const answerFeedback = (v) => {
  if (v) { track(v); toast(v === 'feedback_up' ? '🙌 Thanks! Noted.' : '🙏 Thanks for the honesty!'); }
  try { localStorage.setItem('sm_fb_day', todayUTC()); } catch {}
  show('feedback', false);
};
$('fb-up').onclick = () => answerFeedback('feedback_up');
$('fb-down').onclick = () => answerFeedback('feedback_down');
$('fb-skip').onclick = () => answerFeedback(null);

// ---------- truck aiming: D-pad + drag (drop still happens on ACTION) ----------
const meNow = () => snap?.players.find(p => p.id === myId);
function aimStep(dir) {
  const me = meNow();
  if (!room || !me?.loadMode || !me.cursor) return;
  const [sx, sy] = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[dir];
  const st = scene.gridStepFor(sx, sy);
  room.send('aim', { gx: me.cursor.gx + st.dgx, gz: me.cursor.gz + st.dgz });
  sfx('tick');
}
let dpadRepeat = null;
$('dpad').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button[data-dir]');
  if (!b) return;
  e.preventDefault();
  b.classList.add('down');
  aimStep(b.dataset.dir);
  clearInterval(dpadRepeat);
  dpadRepeat = setInterval(() => aimStep(b.dataset.dir), 220);
  const up = () => { clearInterval(dpadRepeat); b.classList.remove('down'); };
  b.addEventListener('pointerup', up, { once: true });
  b.addEventListener('pointerleave', up, { once: true });
  b.addEventListener('pointercancel', up, { once: true });
});
let lastAim = '';
function dragAim(e) {
  const me = meNow();
  if (!room || !me?.loadMode) return;
  if (e.pointerType === 'touch' && e.type === 'pointerdown' && touches.size > 0) return; // second finger: turning the camera
  if (e.pointerType === 'touch' && e.type === 'pointermove') { const g = touches.get(e.pointerId); if (g && (g.cam || performance.now() - g.t < 160)) return; } // turning the camera, or might be a swipe
  if (e.pointerType !== 'mouse' && e.type === 'pointermove' && !e.buttons && e.pressure === 0) return;
  const cell = scene.pickGrid(e.clientX, e.clientY);
  if (!cell) return;
  const key = cell.gx + ',' + cell.gz;
  if (key === lastAim) return;
  lastAim = key;
  room.send('aim', cell);
}
scene.renderer.domElement.addEventListener('pointerdown', dragAim);
scene.renderer.domElement.addEventListener('pointermove', dragAim);
// mouse: left click = grab/drop, hold left = wrap / take apart; right click = place in the truck (or the same action anywhere)
let mouseAct = false;
const mouseInPlay = () => room && !menuOpen && input.enabled && !$('hud').classList.contains('hidden') && snap?.phase === 'playing';
scene.renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || !mouseInPlay()) return;
  const me = meNow();
  if (myDuel && (e.button === 0 || e.button === 2)) { duelTap(); return; }
  if (e.button === 0 && !me?.loadMode) { mouseAct = true; input.actionDown(); }
  else if (e.button === 2) { if (me?.loadMode) dragAim(e); input.s.tapN++; }
});
addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse' && e.button === 0 && mouseAct) { mouseAct = false; input.actionUp(); } });
scene.renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
// touch gestures on the game view (anywhere that isn't the stick or a button; a second finger works while you steer):
// walking around, drag to turn the camera; in the truck, drag on the truck floor to aim, drag off it (or with a second finger) to turn the camera
const touches = new Map();
const cv = scene.renderer.domElement;
cv.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  // in the truck one finger on the truck floor aims; a finger that lands off it, or a second finger, turns the camera
  const cam = !meNow()?.loadMode || touches.size > 0 || !scene.pickGrid(e.clientX, e.clientY);
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), cam });
});
cv.addEventListener('pointermove', (e) => {
  const g = touches.get(e.pointerId); if (!g) return;
  if (g.cam) turnCam(-(e.clientX - g.x) * 0.008);
  g.x = e.clientX; g.y = e.clientY;
});
const touchEnd = (e) => {
  const g = touches.get(e.pointerId); if (!g) return;
  touches.delete(e.pointerId);
  const me = meNow(), dt = performance.now() - g.t, dist = Math.hypot(e.clientX - g.sx, e.clientY - g.sy);
  void me; void dt; void dist; // (turning a piece is the Rotate / Flip buttons now)
};
cv.addEventListener('pointerup', touchEnd); cv.addEventListener('pointercancel', touchEnd);
/** Turn the camera all the way round, walking about or loading the truck. */
function turnCam(d) {
  if (meNow()?.loadMode) scene.truckYaw = ((scene.truckYaw || 0) + d) % (Math.PI * 2); // all the way round: the wall nearest the camera steps aside
  else scene.camYaw = ((scene.camYaw || 0) + d) % (Math.PI * 2);
}
// hold the wheel (middle button) and move the mouse to turn the camera; double-click the wheel to put it back
let camDrag = null;
scene.renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'mouse' || e.button !== 1) return;
  e.preventDefault(); // no auto-scroll
  const now = performance.now();
  if (now - (camDrag?.up || 0) < 300) { scene.camYaw = 0; scene.truckYaw = 0; camDrag = null; return; }
  camDrag = { x: e.clientX, id: e.pointerId };
  scene.renderer.domElement.setPointerCapture(e.pointerId);
});
scene.renderer.domElement.addEventListener('pointermove', (e) => {
  if (!camDrag?.id || e.pointerId !== camDrag.id) return;
  turnCam((e.clientX - camDrag.x) * 0.008);
  camDrag.x = e.clientX;
});
addEventListener('pointerup', (e) => { if (e.button === 1 && camDrag?.id) camDrag = { up: performance.now() }; });
scene.renderer.domElement.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

// ---------- training complete ----------
function renderTrainingDone(s) {
  if ($('train-done').dataset.done === '1') return;
  $('train-done').dataset.done = '1';
  const me = s.players.find(p => p.id === myId);
  $('td-portrait').innerHTML = portrait(me?.char || 'nova');
  const completed = s.tutorial?.completed === true;
  $('td-title').textContent = completed ? t('training_complete', 'Training complete!') : t('training_ended', 'Training ended');
  $('td-text').textContent = completed
    ? t('you_can_lift_stack_wrap', 'You can lift, stack, wrap and team-carry like a pro. Time for a real move.')
    : t('training_replay', 'You can replay training from the main menu.');
  if (completed) scene.setBanner(myId, '✅ TRAINING COMPLETE');
}
$('td-menu').onclick = () => leaveToMenu(false);
$('td-play').onclick = async () => { await leaveToMenu(); connect(null, { solo: true, mode: '3min', difficulty: 'easy' }); };


// ---------- top-right badge: the box you are carrying / loading / unloading ----------
let carryKey = '';
let unloadBadge = null; // { type, room, until, timer }
onItemIcon((key, url) => { if (carryKey === key) $('hud-carry').querySelector('img').src = url; });
function clearUnloadBadge() {
  if (unloadBadge?.timer) clearTimeout(unloadBadge.timer);
  unloadBadge = null;
}
function showUnloadBadge(itemType, roomName = '') {
  if (!itemType) return;
  clearUnloadBadge();
  const until = performance.now() + 2200;
  const timer = setTimeout(() => {
    if (unloadBadge?.until === until) {
      unloadBadge = null;
      const me = meNow();
      const held = me?.carry ? snap?.items.find(i => i.id === me.carry) : null;
      updateCarryBadge(held, me);
    }
  }, 2250);
  unloadBadge = { type: itemType, room: roomName || '', until, timer };
  const me = meNow();
  const held = me?.carry ? snap?.items.find(i => i.id === me.carry) : null;
  updateCarryBadge(held, me);
}
function updateCarryBadge(held, me) {
  const el = $('hud-carry'); if (!el) return;
  const multiPane = !!couchRun && couchRun.slots.some(s => s.id);
  const carrying = !!held && !!me && !multiPane && snap?.phase === 'playing';
  const unloading = !carrying && !!unloadBadge && performance.now() < unloadBadge.until && snap?.phase === 'playing';
  if (!carrying && !unloading) {
    if (!el.classList.contains('hidden')) el.classList.add('hidden');
    el.classList.remove('loading', 'unloading');
    carryKey = '';
    return;
  }
  const type = carrying ? held.type : unloadBadge.type;
  const opts = carrying ? { wrapped: !!held.wrapped, assembled: !!held.assembled } : { wrapped: false, assembled: false };
  const key = itemIconKey(type, opts);
  if (key !== carryKey) {
    carryKey = key;
    const url = itemIcon(type, opts), img = el.querySelector('img');
    if (url) img.src = url; else img.removeAttribute('src');
    $('hud-carry-name').textContent = tr(ITEM_TYPES[type]?.label || 'Item');
  }
  if (unloading) {
    setText('hud-carry-verb', 'Unloading · Returned to house');
    el.classList.remove('loading');
    el.classList.add('unloading');
  } else {
    setText('hud-carry-verb', me.loadMode ? 'Loading' : 'Carrying');
    el.classList.remove('unloading');
    el.classList.toggle('loading', !!me.loadMode);
  }
  el.classList.remove('hidden');
}
// ---------- loop ----------
let last = performance.now(), lastMap = 0;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (input.pad.cam && snap?.phase === 'playing' && !menuOpen) turnCam(-input.pad.cam * dt * 2.4);
  couchTick(dt, now);
  if (snap?.phase === 'lobby' && !$('lobby').classList.contains('hidden') && !document.getElementById('cb')) {
    const pads = navigator.getGamepads?.() || [];
    const controls = [{ connection: room, pad: couchRun ? pads[couch.pads[0]] : activePad() }];
    for (const slot of couchRun?.slots || []) controls.push({ connection: slot.room, pad: pads[slot.padIndex] });
    for (const { connection, pad } of controls) {
      if (!connection) continue;
      const state = sample(pad);
      const left = !!(state?.btn(4) || (connection !== room && state?.btn(14)));
      const right = !!(state?.btn(5) || (connection !== room && state?.btn(15)));
      const mask = Number(left) + 2 * Number(right);
      const previous = lobbyPadButtons.get(connection.sessionId) || 0;
      lobbyPadButtons.set(connection.sessionId, mask);
      if ((mask & ~previous) === 1) stepLobbyMover(-1, connection);
      if ((mask & ~previous) === 2) stepLobbyMover(1, connection);
      const axis = state?.axes[2] || 0;
      if (Math.abs(axis) > 0.18) scene.rotateLobbyMover(axis * dt * 3.2, connection.sessionId);
    }
  } else if (scene.demoMode && lockerIsOpen()) {
    if (scene.lobbyMover?.stage !== $('locker-stage') && scene.level) refreshLockerPreview();
  } else if (scene.demoMode && !$('home').classList.contains('hidden')) {
    if (homeMoverDirty || scene.lobbyMover?.stage !== $('home-display')) {
      const id = prefChar === 'custom' || charUnlocked(prefChar, myProfile) ? prefChar : 'nova';
      scene.showLobbyCrew([{
        playerId: 'home', id, suit: prefSuit, custom: id === 'custom' ? customOpts().custom : null,
        name: id === 'custom' ? customName() : charInfo(id).name, selected: true,
      }], $('home-display'));
      homeMoverDirty = false;
    }
  } else if (snap?.phase !== 'lobby') scene.clearLobbyMover();
  spinMenuMover(dt);
  scene.frame(dt);
  const inPlay = snap && !$('hud').classList.contains('hidden');
  if (inPlay) scene.adapt(dt);
  if (inPlay && now - lastMap > 100) { lastMap = now; drawMinimap($('minimap'), scene.level, snap, myId, helpPings, scene.objectivePos()); } // 10 Hz is plenty
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
route();

// expose for automated smoke checks
window.__sm = { feelStats, get couch() { return couch; }, get couchRun() { return couchRun; }, get social() { return social; }, get snap() { return snap; }, get myId() { return myId; }, get room() { return room; }, inRamp, send: (t, m) => room?.send(t, m), scene, get padNav() { return padNav; } };
