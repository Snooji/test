// Review notes for the two menu node maps (/flowmap and /map): same note protocol as the maps' own Python server
// (add / edit / resolve / reopen with revisions), saved as JSON next to the game so it can be exported and shared.
// Local and offline builds always have it; a public deployment must opt in with MENU_NOTES=1.
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';

const MAPS = { flowmap: 'flow-feedback.json', map: 'menu-feedback.json' };
export function menuNoteRoutes(app, publicDir = path.resolve('dist'), dir = process.env.MENU_NOTES_DIR || process.env.DATA_DIR || path.resolve('data')) {
  if (process.env.NODE_ENV === 'production' && process.env.MENU_NOTES !== '1' && !process.env.ELECTRON_RUN) return;
  for (const [name, file] of Object.entries(MAPS)) {
    const target = path.join(dir, file);
    let nodes = {};
    try { nodes = JSON.parse(fs.readFileSync(path.join(publicDir, name, 'map.json'), 'utf8')); } catch { /* maps not built: notes stay empty */ }
    const read = () => { try { return JSON.parse(fs.readFileSync(target, 'utf8')); } catch { return { version: 1, notes: [] }; } };
    const write = (data) => { fs.mkdirSync(dir, { recursive: true }); const tmp = `${target}.tmp`; fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n'); fs.renameSync(tmp, target); };
    app.get(`/${name}/notes`, (_req, res) => { res.set('Cache-Control', 'no-store').json(read()); });
    app.post(`/${name}/notes`, express.json({ limit: '64kb' }), (req, res) => {
      if (req.get('X-Menu-Review') !== '1') return res.status(403).end();
      const { node, id, action, text, revision } = req.body || {};
      if (!nodes[node] || !/^[0-9a-f-]{20,48}$/.test(String(id)) || !['add', 'edit', 'resolve', 'reopen'].includes(action)) return res.status(400).end();
      const txt = typeof text === 'string' ? text.trim() : '';
      if ((action === 'add' || action === 'edit') && !(txt.length > 0 && txt.length <= 6000)) return res.status(400).end();
      const data = read();
      let note = data.notes.find(m => m.id === id);
      const now = new Date().toISOString().replace(/\.\d+Z$/, '+00:00');
      if (action === 'add') {
        if (!note) data.notes.push(note = { id, node, screen: nodes[node].title, group: nodes[node].group, text: txt, resolved: false, created: now, updated: now, revision: 1 });
        else if (note.node !== node || note.text !== txt) return res.status(409).json(data);
      } else {
        if (!note || note.node !== node || note.revision !== revision) return res.status(409).json(data);
        if (action === 'edit') note.text = txt; else note.resolved = action === 'resolve';
        note.updated = now; note.revision += 1;
      }
      write(data);
      res.set('Cache-Control', 'no-store').json(data);
    });
  }
}
