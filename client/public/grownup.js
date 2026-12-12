/* ask a grown-up before any link leaves the game */
(function () {
  var words = { en: ['Ask a grown-up', 'This opens a website outside the game. Grown-ups: what is', 'Open', 'Cancel'], es: ['Pide a un adulto', 'Esto abre una web fuera del juego. Adultos: ¿cuánto es', 'Abrir', 'Cancelar'], fr: ['Demande à un adulte', 'Ceci ouvre un site hors du jeu. Adultes : combien font', 'Ouvrir', 'Annuler'], pt: ['Peça a um adulto', 'Isto abre um site fora do jogo. Adultos: quanto é', 'Abrir', 'Cancelar'] };
  addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || !/^https?:$/.test(a.protocol) || a.host === location.host) return;
    e.preventDefault(); e.stopPropagation();
    var lang = 'en'; try { lang = localStorage.getItem('sm_lang') || 'en'; } catch (x) {}
    var t = words[lang] || words.en, x = 6 + Math.floor(Math.random() * 4), y = 6 + Math.floor(Math.random() * 4);
    var d = document.createElement('dialog'); d.id = 'grownup';
    d.style.cssText = 'max-width:340px;border:3px solid #101b28;border-radius:12px;padding:20px;background:#ffe9c9;color:#101b28;font:18px/1.4 system-ui,sans-serif';
    d.innerHTML = '<form method="dialog"><h2 style="margin:0 0 8px;font-size:22px"></h2><p></p><input inputmode="numeric" autocomplete="off" style="font-size:20px;width:100%;min-height:48px;box-sizing:border-box"><p style="display:flex;gap:12px;margin:14px 0 0"><button type="button" data-ok style="flex:1;min-height:48px;font-size:18px"></button><button style="flex:1;min-height:48px;font-size:18px"></button></p></form>';
    d.querySelector('h2').textContent = t[0]; d.querySelector('p').textContent = t[1] + ' ' + x + ' × ' + y + '?';
    var b = d.querySelectorAll('button'), input = d.querySelector('input'); b[0].textContent = t[2]; b[1].textContent = t[3]; input.setAttribute('aria-label', x + ' × ' + y);
    function go() { if (Number(input.value) === x * y) { d.close(); window.open(a.href, '_blank', 'noopener'); } else { input.value = ''; input.focus(); } }
    b[0].onclick = go; input.onkeydown = function (k) { if (k.key === 'Enter') { k.preventDefault(); go(); } };
    d.onclose = function () { d.remove(); };
    document.body.appendChild(d); d.showModal(); input.focus();
  }, true);
})();
