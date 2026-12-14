/** A yes/no age question before anything asks for a name or email. No birthdate is asked or stored: only "adult" or "child". */
import { t } from './i18n.js';

/** show a two-button dialog; buttons: [[label, onPick]] */
function ask(title, text, buttons) {
  document.getElementById('age-check')?.remove();
  const d = document.createElement('dialog'); d.id = 'age-check';
  const h = document.createElement('h2'), p = document.createElement('p'), row = document.createElement('div');
  h.textContent = title; p.textContent = text;
  for (const [label, pick] of buttons) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.onclick = () => { d.close(); d.remove(); pick?.(); };
    row.append(b);
  }
  d.append(h, p, row); document.body.append(d); d.showModal();
}

/** onAdult: they said yes. onChild: they said no (or said so before) and want to play without signing up. */
export function ageCheck({ onAdult, onChild }) {
  const save = (v) => { try { localStorage.setItem('sm_age', v); } catch {} };
  const child = () => ask(t('age.child.title', 'Play without signing up'),
    t('age.child.text', 'You don’t need a name or email to play. Ask a grown-up before sharing anything about yourself.'),
    [[t('age.play', 'Play'), onChild], [t('age.cancel', 'Cancel')]]);
  let known = null; try { known = localStorage.getItem('sm_age'); } catch {}
  if (known === 'child') return child();
  ask(t('age.title', 'Are you 13 or older?'), t('age.text', 'We ask before anyone signs up.'),
    [[t('age.yes', 'Yes'), () => { save('adult'); onAdult(); }], [t('age.no', 'No'), () => { save('child'); child(); }]]);
}
