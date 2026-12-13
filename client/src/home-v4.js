// Main menu (UI kit v3 layout): the new home buttons drive the existing handlers, and mirror the legacy label's live state
// (name, rank, portrait, counts, Quick Play summary), so nothing about the game flow had to be rewritten.
const $ = (id) => document.getElementById(id);
const PROXY = { 'hv-social': 'btn-friends', 'hv-rewards': 'btn-rewards', 'hv-gear': 'btn-settings', 'hv-account': 'btn-clockin', 'hv-quick': 'btn-quick', 'hv-profile': 'btn-crew' };
export function initHomeV4() {
  const root = $('home-v4');
  if (!root) return;
  for (const [mine, legacy] of Object.entries(PROXY)) {
    if (legacy === 'btn-crew') continue; // wired in main.js (opens Crew & Record)
    $(mine).addEventListener('click', () => $(legacy)?.click());
  }
  const text = (id) => ($(id)?.textContent || '').trim();
  let queued = false;
  const sync = () => {
    queued = false;
    const signed = $('home-badge').classList.contains('in');
    $('hv-name').textContent = signed ? text('home-hi') : (document.documentElement.lang === 'es' ? 'Invitado' : 'Guest');
    $('hv-rank').textContent = signed ? text('home-rank') : text('btn-clockin');
    const photo = $('badge-photo');
    if ($('hv-avatar').dataset.src !== photo.innerHTML) { $('hv-avatar').innerHTML = photo.innerHTML; $('hv-avatar').dataset.src = photo.innerHTML; }
    $('hv-account-label').textContent = text('btn-clockin') || 'Account';
    $('hv-social').hidden = $('btn-friends').classList.contains('hidden');
    $('hv-rewards').hidden = $('btn-rewards').classList.contains('hidden');
    const n = text('fr-badge');
    $('hv-social-count').textContent = n; $('hv-social-count').classList.toggle('hidden', !n || $('fr-badge').classList.contains('hidden'));
    $('hv-rewards-pip').classList.toggle('hidden', !$('btn-rewards').querySelector('.nv-badge:not(.hidden), .pip:not(.hidden)'));
    $('hv-sub').textContent = text('qp-summary');
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(sync); } };
  new MutationObserver(queue).observe($('home').querySelector('.ship-label'), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  sync();
}
