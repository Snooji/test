// One mover picker for the lobby and the Locker: a pinned "Custom mover" row with an Edit button, a grid of portrait + name tiles
// (unlocked first), the locked movers folded away at the end, and ONE detail strip for the selected mover (kind, blurb, unlock progress).
import { portrait, charInfo, CREW_ORDER } from './portraits.js';
import { charUnlocked, unlockText, unlockProgress } from '../../shared/roster.js';
import { customThumb, customName } from './builder.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** shared view state: which locked mover is being looked at, and whether the locked group is open */
export const view = { peek: null, showLocked: false, lockerPage: 0 };

/**
 * mode 'lobby' (tiles are .char) or 'locker' (tiles are .lk-char); sel = the selected id; players = the lobby roster (taken movers).
 * Returns the picker HTML; the click handlers live in main.js.
 */
export function moverPicker({ mode, sel, profile, players = [], myId, t }) {
  const base = mode === 'lobby' ? 'char' : 'lk-char';
  const takenBy = (k) => players.find(p => p.char === k && p.id !== myId);
  const open = CREW_ORDER.filter(k => charUnlocked(k, profile)), shut = CREW_ORDER.filter(k => !charUnlocked(k, profile));
  const shown = view.peek && CREW_ORDER.includes(view.peek) ? view.peek : sel;
  const tile = (k) => {
    const c = charInfo(k), lock = !charUnlocked(k, profile), who = takenBy(k), on = (mode === 'locker' ? shown : sel) === k;
    const tk = who ? t('mv.taken_by', 'taken by {name}', { name: who.name }) : '';
    const label = c.name + (who ? ` (${tk})` : lock ? ` (${t('mv.locked', 'locked')})` : '');
    return `<button class="${base} mv-tile ${on ? 'on' : ''} ${lock ? 'locked' : ''} ${who ? 'taken' : ''}" data-char="${k}" aria-pressed="${on}" aria-label="${esc(label)}" ${who ? `disabled title="${esc(tk)}"` : ''}>${portrait(k)}<b>${esc(c.name)}</b>${lock ? '<i class="mv-lk" aria-hidden="true">🔒</i>' : who ? '<i class="mv-lk" aria-hidden="true">👤</i>' : ''}</button>`;
  };
  const customOn = sel === 'custom';
  const row = `<div class="mv-custom ${customOn ? 'on' : ''}"><button class="${base} mv-tile mv-ctile ${customOn ? 'on' : ''}" data-char="custom" aria-pressed="${customOn}" aria-label="${esc(t('cb.title', 'Custom mover') + ' — ' + t('cb.build', 'Build your own').toLowerCase())}"><span class="mv-thumb">${customThumb(56)}</span><span class="mv-ct"><b>${esc(t('cb.title', 'Custom mover'))}</b><small>${esc(t('cb.build', 'Build your own'))}</small></span></button><button class="mv-edit" data-edit aria-label="${esc(t('cb.title', 'Custom mover') + ': ' + t('mv.edit', 'Edit'))}"><span aria-hidden="true">✎</span> ${esc(t('mv.edit', 'Edit'))}</button></div>`;
  const lockedShown = view.showLocked || (shown && shut.includes(shown));
  const info = detail(shown, { mode, sel, profile, t });
  const identity = mode === 'locker'
    ? `<div class="locker-identity" data-preview-mover="${esc(shown || 'nova')}"><span class="locker-identity-thumb" aria-hidden="true">${shown === 'custom' ? customThumb(56) : portrait(shown || 'nova')}</span>${info}<button type="button" data-edit class="locker-edit-icon" aria-label="${esc(t('mv.edit', 'Edit custom mover'))}"></button></div>`
    : info;
  const extra = `${shut.length ? `<button class="mv-more" data-more aria-expanded="${lockedShown}">🔒 ${esc(t('mv.locked_n', '{n} locked', { n: shut.length }))} <span aria-hidden="true">${lockedShown ? '▴' : '▾'}</span></button><div class="mv-grid mv-locked" ${lockedShown ? '' : 'hidden'}>${shut.map(tile).join('')}</div>` : ''}`;
  if (mode !== 'locker') return `<div class="mv-pick">${row}${identity}<div class="mv-grid">${open.map(tile).join('')}</div>${extra}</div>`;
  const list = [...open, ...shut];
  const pages = Math.max(1, Math.ceil(list.length / 6));
  view.lockerPage = Math.max(0, Math.min(view.lockerPage, pages - 1));
  const index = view.lockerPage;
  return `<div class="mv-pick">${identity}<section class="locker-inventory">
    <div class="locker-page"><h3>${esc(t('mv.your_movers', 'Your movers'))} (${open.length}/${list.length})</h3>
      <div><button type="button" data-locker-page="-1" aria-label="Previous mover page" ${index === 0 ? 'disabled' : ''}>‹</button><span aria-live="polite">${index + 1}/${pages}</span><button type="button" data-locker-page="1" aria-label="Next mover page" ${index + 1 >= pages ? 'disabled' : ''}>›</button></div>
    </div>
    <div class="mv-grid locker-core">${list.slice(index * 6, index * 6 + 6).map(tile).join('')}</div></section>
    <div class="locker-actions"><button type="button" data-edit class="locker-rename">Rename</button><button type="button" data-edit class="locker-manage">Manage</button></div>
    <button type="button" class="locker-primary ${shown === sel ? 'locker-equipped' : ''}" ${shown === sel || shut.includes(shown) ? 'disabled' : 'data-equip-preview'}>${shown === sel ? 'Equipped' : shut.includes(shown) ? 'Locked' : 'Equip Mover'}</button>
  </div>`;
}

function detail(k, { mode, sel, profile, t }) {
  const mine = `<div class="mv-st on">✓ ${esc(mode === 'lobby' ? t('your_mover', 'Your mover') : t('mv.equipped', 'Equipped'))}</div>`;
  if (k === 'custom') return `<div class="mv-detail" aria-live="polite"><div class="mv-dh"><b>${esc(customName())}</b><em>${esc(t('cb.title', 'Custom mover'))}</em></div>${mine}</div>`;
  if (!k) return '<div class="mv-detail" aria-live="polite"></div>';
  const c = charInfo(k), lock = !charUnlocked(k, profile);
  const st = lock ? `<div class="mv-st lock">🔒 ${esc(unlockText(k))}<span class="mv-bar"><i style="width:${Math.round(unlockProgress(k, profile) * 100)}%"></i></span></div>` : sel === k ? mine : '';
  return `<div class="mv-detail" aria-live="polite"><div class="mv-dh"><b>${esc(c.name)}</b><em>${esc(c.kind || '')}</em></div>${c.blurb ? `<p>${esc(c.blurb)}</p>` : ''}${st}</div>`;
}

/** keep keyboard focus on the same control after the picker re-renders itself */
export function keepFocus(el, render) {
  const a = document.activeElement, inside = a && el.contains(a);
  const key = inside ? (a.dataset.char ? `[data-char="${a.dataset.char}"]` : a.hasAttribute('data-edit') ? '[data-edit]' : a.hasAttribute('data-more') ? '[data-more]' : a.dataset.lockerStep ? `[data-locker-step="${a.dataset.lockerStep}"]` : a.dataset.lockerPage ? `[data-locker-page="${a.dataset.lockerPage}"]` : null) : null;
  render();
  if (key) el.querySelector(key + ':not(:disabled)')?.focus({ preventScroll: true });
}
