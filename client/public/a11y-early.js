/* accessibility prefs applied before first paint (colour assist, text size, reduced motion); same keys as src/a11y.js */
try {
  var d = document.documentElement, g = function (k) { return localStorage.getItem('sm_' + k); }, cb = g('cb'), tx = g('text'), mo = g('motion');
  if (cb === 'rg' || cb === 'tri') d.setAttribute('data-cb', cb);
  if (tx === 'large' || tx === 'xl') { d.setAttribute('data-text', tx); d.style.setProperty('--ts', tx === 'xl' ? '1.3' : '1.15'); }
  if (g('contrast') === 'on') d.setAttribute('data-contrast', '');
  if (mo === 'on' || (mo !== 'off' && matchMedia('(prefers-reduced-motion: reduce)').matches)) d.classList.add('calm');
} catch (e) { /* storage blocked: defaults */ }
