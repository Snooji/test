// One mover picker for the lobby and the Locker: a pinned "Custom mover" row with an Edit button, a grid of portrait + name tiles
// (unlocked first), the locked movers folded away at the end, and ONE detail strip for the selected mover (kind, blurb, unlock progress).
import { portrait, charInfo, CREW_ORDER } from './portraits.js';
import { charUnlocked, unlockText, unlockProgress } from '../../shared/roster.js';
import { customThumb, customName } from './builder.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** shared view state: which locked mover is being looked at, and whether the locked group is open */
export const view = { peek: null, showLocked: false };

/**
 * mode 'lobby' (tiles are .char) or 'locker' (tiles are .lk-char); sel = the selected id; players = the lobby roster (taken movers).
 * Returns the picker HTML; the click handlers live in main.js.
 */
export function moverPicker({ mode, sel, profile, players = [], myId, t }) {
  const base = mode === 'lobby' ? 'char' : 'lk-char';
  const takenBy = (k) => players.find(p => p.char === k && p.id !== myId);
  const open = CREW_ORDER.filter(k => charUnlocked(k, profile)), shut = CREW_ORDER.filter(k => !charUnlocked(k, profile));
  const tile = (k) => {
    const c = charInfo(k), lock = !charUnlocked(k, profile), who = takenBy(k), on = sel === k;
    const tk = who ? t('mv.taken_by', 'taken by {name}', { name: who.name }) : '';
    const label = c.name + (who ? ` (${tk})` : lock ? ` (${t('mv.locked', 'locked')})` : '');
    return `<button class="${base} mv-tile ${on ? 'on' : ''} ${lock ? 'locked' : ''} ${who ? 'taken' : ''}" data-char="${k}" aria-pressed="${on}" aria-label="${esc(label)}" ${who ? `disabled title="${esc(tk)}"` : ''}>${portrait(k)}<b>${esc(c.name)}</b>${lock ? '<i class="mv-lk" aria-hidden="true">🔒</i>' : who ? '<i class="mv-lk" aria-hidden="true">👤</i>' : ''}</button>`;
  };
  const customOn = sel === 'custom';
  const row = `<div class="mv-custom ${customOn ? 'on' : ''}"><button class="${base} mv-tile mv-ctile ${customOn ? 'on' : ''}" data-char="custom" aria-pressed="${customOn}" aria-label="${esc(t('cb.title', 'Custom mover') + ' — ' + t('cb.build', 'Build your own').toLowerCase())}"><span class="mv-thumb">${customThumb(56)}</span><span class="mv-ct"><b>${esc(t('cb.title', 'Custom mover'))}</b><small>${esc(t('cb.build', 'Build your own'))}</small></span></button><button class="mv-edit" data-edit aria-label="${esc(t('cb.title', 'Custom mover') + ': ' + t('mv.edit', 'Edit'))}"><span aria-hidden="true">✎</span> ${esc(t('mv.edit', 'Edit'))}</button></div>`;
  const shown = view.peek && CREW_ORDER.includes(view.peek) ? view.peek : sel;
  const lockedShown = view.showLocked || (shown && shut.includes(shown));
  const preview = mode === 'locker' ? `<div class="locker-showcase" data-preview-mover="${esc(shown || 'nova')}">
    <button type="button" data-locker-step="-1" aria-label="${esc(t('lobby.previous', 'Previous mover'))}">‹</button>
    <div class="locker-figure">${shown === 'custom' ? customThumb(192) : portrait(shown)}</div>
    <button type="button" data-locker-step="1" aria-label="${esc(t('lobby.next', 'Next mover'))}">›</button>
  </div>` : '';
  const info = detail(shown, { mode, sel, profile, t });
  const identity = mode === 'locker'
    ? `<div class="locker-identity" data-preview-mover="${esc(shown || 'nova')}">${info}<button type="button" data-edit class="locker-edit-icon" aria-label="${esc(t('mv.edit', 'Edit custom mover'))}"></button></div>`
    : info;
  const extra = `${shut.length ? `<button class="mv-more" data-more aria-expanded="${lockedShown}">🔒 ${esc(t('mv.locked_n', '{n} locked', { n: shut.length }))} <span aria-hidden="true">${lockedShown ? '▴' : '▾'}</span></button><div class="mv-grid mv-locked" ${lockedShown ? '' : 'hidden'}>${shut.map(tile).join('')}</div>` : ''}`;
  if (mode !== 'locker') return `<div class="mv-pick">${row}${identity}<div class="mv-grid">${open.map(tile).join('')}</div>${extra}</div>`;
  return `<div class="mv-pick">${preview}${identity}<div class="mv-grid locker-core">${open.slice(0, 6).map(tile).join('')}</div><details class="locker-extra" ${lockedShown ? 'open' : ''}><summary>${esc(t('mv.more', 'More movers'))}</summary><div class="mv-grid">${open.slice(6).map(tile).join('')}</div>${extra}${row}</details></div>`;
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
  const key = inside ? (a.dataset.char ? `[data-char="${a.dataset.char}"]` : a.hasAttribute('data-edit') ? '[data-edit]' : a.hasAttribute('data-more') ? '[data-more]' : a.dataset.lockerStep ? `[data-locker-step="${a.dataset.lockerStep}"]` : null) : null;
  render();
  if (key) el.querySelector(key + ':not(:disabled)')?.focus({ preventScroll: true });
}
