// Result share card: a 1080x1350 PNG drawn on a 2D canvas, in the same dusk-and-orange style as the OG image (og.js).
import { cardModel } from '../../shared/share.js';

const DISPLAY = "'Bungee', 'Arial Black', Impact, sans-serif", UI = "'Barlow Semi Condensed', 'Arial Narrow', system-ui, sans-serif", MONO = "'IBM Plex Mono', ui-monospace, Menlo, monospace";

function fit(ctx, text, font, max, start) { // shrink a line until it fits
  let s = start; do { ctx.font = font(s); s -= 2; } while (ctx.measureText(text).width > max && s > 24);
}

export async function drawCard(input, siteUrl) {
  const m = cardModel(input), W = 1080, H = 1350;
  try { await Promise.all([document.fonts.load(`40px Bungee`), document.fonts.load(`40px 'Barlow Semi Condensed'`), document.fonts.load(`40px 'IBM Plex Mono'`)]); } catch {}
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const sky = x.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#2a1a12'); sky.addColorStop(.55, '#171310'); sky.addColorStop(1, '#0f0c09');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  const glow = x.createRadialGradient(W / 2, 0, 40, W / 2, 0, 900); glow.addColorStop(0, 'rgba(255,138,61,.35)'); glow.addColorStop(1, 'rgba(255,138,61,0)');
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const text = (t, y, font, color, shadow) => { x.font = font; if (shadow) { x.fillStyle = shadow; x.fillText(t, W / 2, y + 6); } x.fillStyle = color; x.fillText(t, W / 2, y); };
  text('STARSIDE MOVERS PRESENTS', 110, `700 30px ${UI}`, '#ffb35c');
  text('JUST MOVE IT!', 230, `110px ${DISPLAY}`, '#fbf3e6', '#6b3410');
  // the house
  x.fillStyle = 'rgba(244,234,216,.08)'; x.strokeStyle = 'rgba(244,234,216,.22)'; x.lineWidth = 3;
  x.beginPath(); x.roundRect(70, 290, W - 140, 640, 36); x.fill(); x.stroke();
  fit(x, m.house, (s) => `${s}px ${DISPLAY}`, W - 220, 62); x.fillStyle = '#fbf3e6'; x.fillText(m.house, W / 2, 380);
  if (m.code) text(m.code, 432, `600 34px ${MONO}`, '#b9ab95');
  text(String(m.score), 640, `190px ${DISPLAY}`, '#ff8a3d', '#6b3410');
  text('POINTS', 700, `700 34px ${UI}`, '#e9dcc8');
  const stats = [];
  if (m.place) stats.push([m.of > 1 ? `#${m.place} of ${m.of}` : 'Solo move', 'RANK']);
  if (m.xp != null) stats.push([`+${m.xp}`, 'XP']);
  stats.push([String(m.pieces), 'PIECES LOADED']);
  const cw = (W - 140) / stats.length;
  stats.forEach(([v, l], i) => {
    const cx = 70 + cw * (i + .5);
    x.font = `46px ${DISPLAY}`; x.fillStyle = '#ffd166'; x.fillText(v, cx, 805);
    x.font = `700 24px ${UI}`; x.fillStyle = '#b9ab95'; x.fillText(l, cx, 850);
  });
  // the crew: first names only
  if (m.crew.length) {
    text('THE CREW', 1010, `700 28px ${UI}`, '#ffb35c');
    fit(x, m.crew.join(' · '), (s) => `700 ${s}px ${UI}`, W - 160, 52); x.fillStyle = '#fbf3e6'; x.fillText(m.crew.join(' · '), W / 2, 1075);
  }
  x.fillStyle = '#ff8a3d'; x.beginPath(); x.roundRect(240, 1150, W - 480, 92, 22); x.fill();
  text('Think you can beat it?', 1212, `700 40px ${UI}`, '#1f1a16');
  text(String(siteUrl || '').replace(/^https?:\/\//, '').replace(/\/$/, ''), 1305, `600 32px ${MONO}`, '#e9dcc8');
  return c;
}

export const cardBlob = (canvas) => new Promise(res => canvas.toBlob(res, 'image/png'));

/** share the PNG through the native sheet when it can take files, else download it */
export async function shareCard(input, siteUrl, text) {
  const blob = await cardBlob(await drawCard(input, siteUrl));
  const file = new File([blob], 'just-move-it-result.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Just Move It!', text }); return 'shared'; } catch (e) { if (e?.name === 'AbortError') return 'cancelled'; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'downloaded';
}
