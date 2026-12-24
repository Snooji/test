import menuCss from './starside-menu.css?inline';
import themeCss from './ui/theme-game.css?inline'; // toy moving-day look for the menu (shadow root)
import sheetCss from './ui/theme-game-sheets.css?inline'; // the same look for the sheets, HUD and overlays
// The Starside menu (UI kit v3 demo, Kit/flow): main menu, Play Modes, Social, Account, Rewards and Crew & Record built from the
// demo's markup and art. It owns no game logic: every button drives the existing handlers (through the legacy panes, which stay
// mounted underneath) and every value shown is read back from the game, so saves, queues, friends and rewards keep working.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const ROOT = '/starside-ui/';
let C = {}, REF = {}, api = null, root = null, host = null, ready = false;
let override = false, pauseLegacy = false;
let view = 'home', play = 'solo-online', period = 'daily', scope = 'everyone', linkShown = false;
const JOBKEY = { full: 'full', sab: 'sabotage', contracts: 'contracts' };
const JOBBACK = { full: 'full', sabotage: 'sab', contracts: 'contracts' };

const art = (k) => (REF[k] ? ROOT + REF[k] : '');
const img = (k, cls = '') => (REF[k] ? `<img class="${cls}" data-asset="${k}" src="${art(k)}" alt="">` : '');
const title = (k) => C[k]?.name || k;
function btn(k, sel = false, off = false, extra = '') {
  const spec = C[k]; if (!spec) return '';
  const st = off ? 'disabled' : sel ? 'selected' : 'rest';
  return `<button class="art ${spec.family === 'home' ? 'home-key' : spec.family}" data-k="${k}" aria-label="${esc(spec.name)}" ${spec.states.selected ? `aria-pressed="${sel}" ` : ''}${off ? 'disabled' : ''}>${img(k + '-' + (spec.states[st] ? st : 'rest'))}${extra}</button>`;
}
const groups = (keys, selected = '', off = []) => `<div class="group" style="--cols:${keys.length}">${keys.map(k => btn(k, k === selected, off.includes(k))).join('')}</div>`;
function paint(el) { // hover / press / focus art, the same state order the demo uses
  const k = el?.dataset?.k, i = el?.firstElementChild; if (!k || !i?.dataset?.asset) return;
  const st = el.disabled ? 'disabled' : el.matches(':active') ? 'pressed' : el.matches(':focus-visible') ? 'focused'
    : el.matches(':hover') && matchMedia('(hover:hover)').matches ? 'hover' : el.getAttribute('aria-pressed') === 'true' ? 'selected' : 'rest';
  const id = k + '-' + st;
  if (i.dataset.asset !== id && REF[id]) { i.dataset.asset = id; i.src = art(id); }
}

// ---- reading the game ----
const legacy = {
  pressed: (group) => document.querySelector(`#contracts [data-job-group="${group}"][aria-pressed="true"]`)?.dataset.jobKey,
  pick: (group, key) => document.querySelector(`#contracts [data-job-group="${group}"][data-job-key="${key}"]`)?.click(),
  signedIn: () => $('home-badge')?.classList.contains('in'),
};
const profile = () => ({ name: ($('home-hi')?.textContent || '').trim(), rank: ($('home-rank')?.textContent || '').trim(), photo: $('badge-photo')?.innerHTML || '', signed: legacy.signedIn() });
const summary = () => ($('qp-summary')?.textContent || '').trim();

function homeView() {
  const p = profile();
  const n = Number(($('fr-badge')?.textContent || '').trim()) || 0;
  const pip = n ? `<span class="pip count" aria-hidden="true">${n}</span>` : '';
  if (api.test()) return `<section class="home"><div class="top"><span></span><div class="line">${btn('settings')}</div></div>
    <img class="brand" src="${ROOT}logo.svg" alt="Just Move It! Starside Movers"><div class="stage" aria-hidden="true"></div>
    <div class="dock"><div class="group midgrid">${btn('play-modes')}${btn('crew-record')}</div>${btn('quick')}<div class="summary">${esc(($('home-pad-hint')?.textContent || '').trim())}</div></div></section>`;
  return `<section class="home"><div class="top"><button data-act="profile" aria-label="View employee record" class="profile"><span class="mini">${p.photo}</span><span><b>${esc(p.signed ? p.name : api.t('guest', 'Guest'))}</b><small>${esc(p.signed ? p.rank : api.t('clock_in', 'Clock in'))}</small></span></button><div class="line">${btn('account')}${btn('settings')}</div></div>
    <img class="brand" src="${ROOT}logo.svg" alt="Just Move It! Starside Movers"><div class="stage" aria-hidden="true"></div>
    <div class="dock"><div class="group midgrid">${btn('play-modes')}${btn('crew-record')}${btn('social', false, false, pip)}${btn('rewards', false, false, document.querySelector('#rw-list [data-claim]') ? img('badge-pip', 'pip small') : '')}</div>${btn('quick')}<div class="summary">${esc(summary())}</div></div></section>`;
}
function sheet(label, inside, tabs = '', cls = '') {
  return `<div class="overlay"><section class="sheet paper ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="sheethead"><h1>${esc(label)}</h1><i class="stripes"></i>${btn('close')}</div>${tabs}<div class="scroll content">${inside}</div></section></div>`;
}
function modesView() {
  const job = JOBBACK[legacy.pressed('tab')] || 'full';
  const queue = legacy.pressed('mode') || 'solo';
  const access = legacy.pressed('access') || 'public';
  const diff = legacy.pressed('difficulty') || 'normal';
  const contract = legacy.pressed('contract') || 'daily';
  let body = '';
  if (play === 'solo-online') {
    body = groups(['full', 'sab', 'contracts'], job) + img('card-' + job);
    body += job === 'contracts' ? groups(['daily', 'weekly', 'season', 'tournament'], contract, ['season']) : api.test() ? '' : groups(['solo', 'unranked', 'ranked'], queue);
    if (!api.test() && queue === 'unranked' && job !== 'contracts') body += groups(['public', 'private'], access);
    if (job === 'contracts' || queue !== 'ranked') body += `<div class="level"><div class="caps">${esc(api.t('ai_difficulty', 'AI difficulty'))}</div>${groups(['easy', 'normal', 'hard'], diff)}</div>`;
    body += (job === 'contracts' || queue !== 'ranked') ? btn(job === 'contracts' ? 'launch' : 'start') : '';
  } else if (play === 'training') body = img('card-training') + btn('start-training');
  else {
    const slots = [...document.querySelectorAll('#couch-slots .couch-slot')];
    body = `<p class="pad">${esc(api.test() ? 'Press any button on a controller to join.' : api.t('couch.hint', 'Press Start on a controller to join or leave.'))}</p>`;
    slots.forEach((s, i) => { body += `<div class="slotimg" aria-label="Player ${i + 1}">${img('player-' + (i + 1) + (s.classList.contains('on') ? '-on' : '-off'))}</div>`; });
    const joined = slots.filter(s => s.classList.contains('on')).length;
    body += btn('scan') + ($('couch-found')?.textContent ? `<p class="pad">${esc($('couch-found').textContent)}</p>` : '');
    body += $('couch-play')?.disabled ? btn('join', false, true) : btn('couch-start');
    if (joined) body += `<p class="pad">${joined} joined</p>`;
  }
  return sheet(api.t('play_modes', 'Play Modes'), body, `<div class="modebar">${groups(['solo-online', 'couch', 'training'], play)}</div>`);
}
function socialView() {
  const ok = !$('fr-me')?.classList.contains('hidden');
  let s = '';
  if (!ok) return sheet(api.t('social', 'Social'), `<div class="info"><h3>${esc($('fr-signin-title')?.textContent || '')}</h3><p>${esc($('fr-signin-note')?.textContent || '')}</p></div><div class="line">${btn('account')}</div>`);
  s += `<h3 class="pad">${esc(api.t('friend_requests', 'Friend requests'))}</h3>`;
  const reqs = [...document.querySelectorAll('#fr-req-list li')];
  s += reqs.length ? reqs.map((li, i) => `<div class="info request"><div><strong>${esc(li.querySelector('b')?.textContent || '')}</strong></div><div class="line friendActions">${btn('accept')}${btn('decline')}</div></div>`.replace(/<button class="art small" data-k="(accept|decline)"/g, `<button class="art small" data-req="${i}" data-k="$1"`)).join('') : `<p class="info">${esc(api.t('fr.none', 'No pending requests.'))}</p>`;
  s += `<div class="info"><h3>${esc(api.t('your_friend_code', 'Your friend code'))}</h3><div class="line between short"><span class="code">${esc($('fr-code')?.value || '')}</span>${btn('copy')}</div></div>`;
  s += `<div class="info"><h3>${esc(api.t('add_a_friend', 'Add a friend'))}</h3><div class="line short"><input id="sm-friend-code" class="input" placeholder="${esc($('fr-add-code')?.placeholder || '')}" maxlength="9" aria-label="${esc(api.t('friend_code_label', 'Friend code'))}">${btn('add')}</div><p id="sm-friend-msg" role="alert">${esc($('fr-err')?.textContent || '')}</p></div>`;
  s += `<h3 class="pad">${esc(api.t('friends', 'Friends'))}</h3>`;
  const fl = [...document.querySelectorAll('#fr-list li')];
  s += fl.length ? fl.map(li => `<div class="info line between">${esc(li.querySelector('b')?.textContent || '')}<small>${esc(li.classList.contains('pending') ? 'Request sent' : '')}</small></div>`).join('') : `<p class="info">${esc($('fr-empty')?.textContent || '')}</p>`;
  return sheet(api.t('social', 'Social'), s);
}
function accountView() {
  const p = profile();
  const code = $('fr-link-out');
  return sheet(api.t('m.b.account', 'Account'), `<div class="info line gap"><div style="width:78px" class="accav">${p.photo}</div><div><h2>${esc(p.name)}</h2><p>${esc(p.rank)}</p></div></div>${img('card-device')}${code && !code.classList.contains('hidden') && linkShown ? `<div class="info">${esc(api.t('fr.link_code', 'Link code'))} <strong class="code">${esc(code.textContent)}</strong></div>` : btn('link')}`);
}
function rewardsView() {
  const claims = document.querySelectorAll('#rw-list [data-claim]');
  const earned = claims.length > 0;
  const text = [...document.querySelectorAll('#rw-list .rw, #rw-list li, #rw-list p')].map(e => e.textContent.trim()).filter(Boolean).slice(0, 4);
  return sheet(api.t('rewards', 'Rewards'), `<div class="pad"><span class="stamp">${earned ? 'Earned' : 'Claimed'}</span></div>${img('card-earned')}${text.length ? `<div class="info">${text.map(x => `<p>${esc(x)}</p>`).join('')}</div>` : ''}${$('rw-pct') ? `<div class="info"><strong>${esc($('rw-pct').textContent)}</strong><p>${esc($('rw-offer')?.textContent || '')}</p></div>` : ''}${earned ? btn('claim') : btn('claimed', false, true)}`);
}
function crewView() {
  const stats = [...document.querySelectorAll('#home-stats .manifest > div')].map(d => [d.querySelector('dd')?.textContent || '', d.querySelector('dt')?.textContent || '']);
  const rank = $('home-stats .rankcard b') || document.querySelector('#home-stats .rankcard b');
  const bar = document.querySelector('#home-stats .rankbar i')?.style.width || '0%';
  const rankNote = document.querySelector('#home-stats .rankcard span')?.textContent || '';
  const left = stats.length ? `<div class="rank"><i class="sm-icon award" data-icon="award"></i><div><h3>${esc(api.t('employee_rank', 'Employee rank'))}</h3><h2>${esc(rank?.textContent || '')}</h2><div class="xp"><i style="width:${esc(bar)}"></i></div><p>${esc(rankNote)}</p></div></div><div class="stats">${stats.map(([n, t]) => `<div class="dark"><b>${esc(n)}</b><small>${esc(t)}</small></div>`).join('')}</div>${$('streak')?.textContent ? `<div class="info"><strong>${esc($('streak').textContent)}</strong></div>` : ''}`
    : `<p class="info">${esc(document.querySelector('#home-stats .fine')?.textContent || '')}</p>`;
  const board = $('daily-board')?.innerHTML || '';
  return `<section class="deep"><div class="deephead paper">${btn('back')}<h1>${esc(api.t('crew_record', 'Crew & Record'))}</h1><i class="stripes"></i>${groups(['locker', 'record'], 'record')}</div>
    <div class="deck record"><section class="paper drawer">${left}</section><section class="paper drawer"><h2 class="pad">${esc(api.t('contract_boards', 'Contract boards'))}</h2>${groups(['daily', 'weekly', 'season', 'tournament'], period, ['season'])}${groups(['everyone', 'friends'], scope)}<div class="info legacyboard">${board}</div>${btn('contract')}</section></div></section>`;
}
function settingsView() {
  const cur = document.querySelector('#sheet .crew-ui-tabs [aria-pressed="true"]')?.dataset.uiTab || 'audio';
  return `<section class="deep settings-deep"><div class="deephead paper">${btn('back')}<h1>${esc(api.t('settings', 'Settings'))}</h1><i class="stripes"></i>${groups(['audio', 'graphics', 'controls', 'general'], cur)}${api.test() ? '<button type="button" data-act="simlab">Simulation lab</button>' : ''}</div></section>`;
}
function pauseView() {
  return `<div class="overlay">${`<section class="sheet paper paused" role="dialog" aria-modal="true" aria-label="Paused"><div class="sheethead"><h1>${esc(api.t('paused', 'Paused'))}</h1><i class="stripes"></i>${btn('close')}</div><div class="scroll content">${['resume', 'pause-settings', 'quit'].map(k => btn(k)).join('')}</div></section>`}</div>`;
}
function lockerView() {
  return `<section class="deep locker-deep"><div class="deephead paper">${btn('back')}<h1>${esc(api.t('crew_record', 'Crew & Record'))}</h1><i class="stripes"></i>${api.test() ? '' : groups(['locker', 'record'], 'locker')}</div></section>`;
}
function lobbyView() {
  const on = (id) => document.querySelector(`#${id} .on, #${id} [aria-pressed="true"]`)?.textContent?.trim() || '';
  const [, have, cap] = (document.getElementById('crew-overview-count')?.textContent || '').match(/(\d+)\s*\/\s*(\d+)/) || [];
  const mode = on('games') || api.t('competitive', 'Competitive');
  const bits = [on('modes'), on('lobby-diff') && `${on('lobby-diff')} AI`, on('floors') && `${on('floors')}F`, on('twists')].filter(Boolean).join(' · ');
  return `<section class="bay lobby-bay"><header class="paper"><button class="lc" data-act="lobby-leave" aria-label="Leave lobby">‹</button><h1>${esc(api.t('lobby.title', 'Crew lobby'))}</h1><i class="stripes"></i><b class="code">${esc(document.getElementById('lobby-code')?.textContent || '')}</b><button class="lc" data-act="copy-code">${esc(api.t('lobby.copycode', 'Copy code'))}</button></header>
  <div class="baygrid"><div class="bayleft"><div class="dark summarybox"><span>${have ? esc(have + '/' + cap + ' ' + api.t('movers', 'movers')) : ''}</span><h2>${esc(mode)}</h2><span>${esc(bits)}</span></div></div></div></section>`;
}
const VIEWS = { lobby: lobbyView, locker: lockerView, settings: settingsView, pause: pauseView, home: homeView, modes: modesView, social: socialView, account: accountView, rewards: rewardsView, crew: crewView };
const VIEW_SCREEN = { home: 'home', modes: 'play', locker: 'locker', crew: 'locker', social: 'social', rewards: 'rewards', settings: 'settings', account: 'account' };
const MODAL = new Set(['modes', 'social', 'rewards', 'account']);
const GAME_VIEWS = new Set(['pause']);
let lastScreen = null;
function notifyScreen() {
  if (view === 'pause') return;
  const menuVisible = !$('home')?.classList.contains('hidden') || !$('locker-screen')?.classList.contains('hidden');
  if (!menuVisible) { lastScreen = null; return; }
  const screen = VIEW_SCREEN[view] || 'home';
  if (screen !== lastScreen) {
    lastScreen = screen;
    api?.onScreenChange?.(screen);
  }
}

export function render() {
  if (!ready || !root) return;
  const body = (MODAL.has(view) ? `<div inert aria-hidden="true">${homeView()}</div>` : '') + VIEWS[view]();
  const scroller = root.querySelector('.sheet .content, .drawer');
  const top = scroller?.scrollTop || 0;
  root.innerHTML = body;
  const sc = root.querySelector('.sheet .content, .drawer'); if (sc) sc.scrollTop = top;
  root.dataset.view = view;
  document.body.classList.toggle('sm-modal', view !== 'home');
  notifyScreen();
}
const later = () => setTimeout(render, 40);
function setView(v) { view = v; render(); }
export function setSheet(name) { // called by main.js whenever the legacy sheet changes
  if (!root) return;
  const map = { jobs: 'modes', couch: 'modes', train: 'modes', friends: 'social', rewards: 'rewards', record: 'crew', settings: 'settings' };
  document.body.classList.toggle('sm-settings', name === 'settings');
  const next = map[name] || 'home';
  if (name === 'jobs') play = 'solo-online'; if (name === 'couch') play = 'couch'; if (name === 'train') play = 'training';
  override = !!name && (!map[name] || (name === 'couch' && api.test())); // sign-in / player count / test-build join screen keep the game's own sheet on top
  updateHost();
  if (next !== 'account' || !name) view = next; render();
}
function updateHost() {
  if (!host) return;
  const homeOn = !$('home')?.classList.contains('hidden');
  const lockerOn = !$('locker-screen')?.classList.contains('hidden');
  const lobbyOn = !$('lobby')?.classList.contains('hidden');
  if (lobbyOn && view !== 'pause') view = 'lobby'; else if (!lobbyOn && view === 'lobby') view = 'home';
  else if (lockerOn && view !== 'pause') view = 'locker'; else if (!lockerOn && view === 'locker') view = 'home';
  document.body.classList.toggle('sm-lobby', lobbyOn);
  host.hidden = override || !(homeOn || view === 'pause' || lockerOn || lobbyOn);
}
function watchPause() {
  const gm = $('game-menu'); if (!gm) return;
  const sync = () => {
    const open = !gm.classList.contains('hidden');
    if (open && !pauseLegacy) { view = 'pause'; document.body.classList.add('sm-pause'); }
    else if (!open) { pauseLegacy = false; document.body.classList.remove('sm-pause'); if (view === 'pause') view = 'home'; }
    updateHost(); render();
  };
  new MutationObserver(sync).observe(gm, { attributes: true, attributeFilter: ['class'] });
  const refresh = () => { updateHost(); render(); };
  new MutationObserver(refresh).observe($('home'), { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(refresh).observe($('locker-screen'), { attributes: true, attributeFilter: ['class'] });
  for (const id of ['lobby']) if ($(id)) new MutationObserver(refresh).observe($(id), { attributes: true, attributeFilter: ['class'] });
  for (const id of ['crew-overview-count', 'lobby-code', 'games', 'modes', 'lobby-diff', 'floors', 'twists']) if ($(id)) new MutationObserver(() => { if (view === 'lobby') render(); }).observe($(id), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] });
}
export function showAccount() { view = 'account'; linkShown = false; render(); }

function click(b) {
  const k = b.dataset.k || b.dataset.act;
  switch (k) {
    case 'close': case 'back': if (view === 'locker') return $('locker-back').click(); if (view === 'pause') return $('gm-resume')?.click(); if (view === 'account') return setView('home'); return api.closeSheet();
    case 'play-modes': return api.openSheet('jobs');
    case 'crew-record': case 'profile': return api.test() ? $('btn-locker').click() : api.openSheet('record');
    case 'social': return api.openSheet('friends');
    case 'rewards': return api.openSheet('rewards');
    case 'settings': return api.openSheet('settings');
    case 'audio': case 'graphics': case 'controls': case 'general':
      document.querySelector(`#sheet .crew-ui-tabs [data-ui-tab="${k}"]`)?.click(); return later();
    case 'simlab': return api.simLab();
    case 'account': return legacy.signedIn() ? showAccount() : api.openSheet('hire');
    case 'quick': return $('btn-quick').click();
    case 'solo-online': return api.openSheet('jobs');
    case 'couch': return api.startCouch ? api.startCouch() : api.openSheet('couch');
    case 'training': return api.openSheet('train');
    case 'full': case 'sab': case 'contracts': legacy.pick('tab', JOBKEY[k]); return later();
    case 'solo': case 'unranked': case 'ranked': legacy.pick('mode', k); return later();
    case 'public': case 'private': legacy.pick('access', k); return later();
    case 'easy': case 'normal': case 'hard': legacy.pick('difficulty', k); return later();
    case 'daily': case 'weekly': case 'tournament':
      if (view === 'modes') { legacy.pick('contract', k); return later(); }
      period = k; document.querySelector(`[data-board-kind="${k}"]`)?.click(); return later();
    case 'friends': case 'everyone': scope = k === 'friends' ? 'friends' : 'everyone'; document.querySelector(`[data-board-who="${k === 'friends' ? 'friends' : 'everyone'}"]`)?.click(); return later();
    case 'start': case 'launch': return document.querySelector('#contracts [data-job-group="launch"]')?.click();
    case 'start-training': return $('btn-train').click();
    case 'scan': $('couch-scan')?.click(); return later();
    case 'lobby': case 'couch-start': case 'join': return $('couch-play')?.click();
    case 'copy': $('fr-copy')?.click(); return;
    case 'lobby-leave': return $('btn-lobby-leave')?.click();
    case 'copy-code': return $('btn-copy')?.click();
    case 'add': { const v = root.querySelector('#sm-friend-code')?.value || ''; $('fr-add-code').value = v; $('fr-add').click(); setTimeout(render, 600); return; }
    case 'accept': case 'decline': {
      const li = document.querySelectorAll('#fr-req-list li')[Number(b.dataset.req)];
      li?.querySelector(k === 'accept' ? '[data-fr-accept]' : '[data-fr-remove]')?.click(); return setTimeout(render, 500);
    }
    case 'signin': return api.openSheet('hire');
    case 'link': linkShown = true; $('fr-link-show')?.click(); return setTimeout(render, 700);
    case 'claim': document.querySelector('#rw-list [data-claim]')?.click(); return setTimeout(render, 600);
    case 'resume': return $('gm-resume')?.click();
    case 'pause-settings': pauseLegacy = true; document.body.classList.remove('sm-pause'); view = 'home'; updateHost(); return;
    case 'quit': pauseLegacy = true; document.body.classList.remove('sm-pause'); view = 'home'; updateHost(); return $('gm-quit')?.click();
    case 'locker': if (view === 'locker') return; api.closeSheet(); return $('btn-locker').click();
    case 'record': if (view === 'locker') { $('locker-back').click(); return api.openSheet('record'); } return;
    case 'contract': return api.openSheet('jobs') || (legacy.pick('tab', 'contracts'), later());
    default:
  }
}

export async function initStarsideMenu(options) {
  api = options;
  host = $('sm-menu'); if (!host) return;
  // a shadow root keeps the demo's class names (.sheet, .stamp, .record...) from colliding with the game's own styles
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = menuCss + themeCss;
  const look = document.createElement('style'); // outside the shadow root; added last so it wins over the page sheets
  look.textContent = sheetCss;
  document.head.append(look);
  root = document.createElement('div');
  root.id = 'sm-menu';
  shadow.replaceChildren(style, root);
  [C, REF] = await Promise.all([fetch(ROOT + 'flow/controls.json').then(r => r.json()), fetch(ROOT + 'flow/refs.json').then(r => r.json())]);
  ready = true;
  root.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled && !b.closest('[inert]')) click(b); });
  for (const type of ['pointerover', 'pointerout', 'pointerdown', 'pointerup', 'focusin', 'focusout']) root.addEventListener(type, (e) => { const b = e.target.closest?.('[data-k]'); if (b) requestAnimationFrame(() => paint(b)); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && view === 'account') { e.preventDefault(); setView('home'); } });
  // the legacy label keeps updating (name, rank, counts, summary): redraw when anything we mirror changes
  let q = false;
  const queue = () => { if (!q) { q = true; requestAnimationFrame(() => { q = false; if (!host.hidden) render(); }); } };
  for (const sel of ['#home .ship-label', '#sheet']) { const el = document.querySelector(sel); if (el) new MutationObserver(queue).observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'disabled', 'aria-pressed'] }); }
  setSheet(null);
  watchPause();
  updateHost();
}
