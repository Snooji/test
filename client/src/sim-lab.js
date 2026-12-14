/** Test build only: the simulation lab (Settings). Bot experience slider, AI-vs-recording sweeps and screenshots. */
export const botLevel = () => { try { const v = localStorage.getItem('sm_botlevel'); return v === null ? 50 : Number(v); } catch { return 50; } };

export async function openSimLab({ base, shoot, setLevel }) {
  document.getElementById('sim-lab')?.remove();
  const d = document.createElement('dialog'); d.id = 'sim-lab';
  d.innerHTML = `<h2>Simulation lab</h2>
    <label>Bot experience <b id="sl-val"></b><input type="range" id="sl-level" min="0" max="100" step="5"></label>
    <p>0 = new hire, 50 = normal, 100 = veteran. Applies from your next round.</p>
    <label>Players to replay<select id="sl-replay"><option value="">AI only</option></select></label>
    <label>Rounds per level<select id="sl-rounds"><option>1</option><option selected>3</option><option>5</option></select></label>
    <div><button type="button" id="sl-one">Run this level</button><button type="button" id="sl-all">Compare 0 to 100</button></div>
    <div id="sl-out" role="status"></div>
    <div><button type="button" id="sl-shot">Screenshot the game</button><button type="button" id="sl-close">Close</button></div>`;
  document.body.append(d); d.showModal();
  const $ = (id) => d.querySelector('#' + id), out = $('sl-out');
  const show = () => { $('sl-val').textContent = $('sl-level').value; };
  $('sl-level').value = botLevel(); show();
  $('sl-level').oninput = () => { show(); try { localStorage.setItem('sm_botlevel', $('sl-level').value); } catch {} setLevel(Number($('sl-level').value)); };
  $('sl-close').onclick = () => { d.close(); d.remove(); };
  $('sl-shot').onclick = async () => {
    d.close(); // out of the picture
    const png = await shoot();
    d.showModal();
    const r = await post('/api/sim/shot', { png });
    out.textContent = r.file ? 'Saved ' + r.file : r.error;
  };
  const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({ error: 'No answer from the server.' }));
  const run = async (levels) => {
    out.textContent = 'Running…'; $('sl-one').disabled = $('sl-all').disabled = true;
    const rows = await post('/api/sim/run', { levels, rounds: Number($('sl-rounds').value), replay: $('sl-replay').value });
    $('sl-one').disabled = $('sl-all').disabled = false;
    if (!Array.isArray(rows)) { out.textContent = rows.error; return; }
    const t = document.createElement('table');
    const add = (cells, tag) => { const tr = t.insertRow(); for (const c of cells) { const el = document.createElement(tag); el.textContent = c ?? '-'; tr.append(el); } };
    add(['Level', 'Loaded', 'AI score', 'Player score', 'Breaks'], 'th');
    for (const r of rows) add([r.level, `${r.loaded}/${r.items}`, r.ai, r.human, r.breaks], 'td');
    out.replaceChildren(t);
  };
  $('sl-one').onclick = () => run([Number($('sl-level').value)]);
  $('sl-all').onclick = () => run([0, 25, 50, 75, 100]);
  const list = await fetch(base + '/api/sim/recordings').then(r => r.json()).catch(() => []);
  for (const f of list) $('sl-replay').add(new Option(f.slice(7, 26).replace('T', ' '), f));
}
