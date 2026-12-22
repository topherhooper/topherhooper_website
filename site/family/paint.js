// Watercolour brushes for the family trees. Every shape is seeded by a name, so a tree looks the
// same on every visit. Limbs and twigs grow to the left; turn them to point another way.

let state = 7;
export const rnd = () => (state = (state * 16807) % 2147483647) / 2147483647;
export function seed(name) {
  state = 11;
  for (const c of name) state = (state * 31 + c.charCodeAt(0) * 7919) % 2147483647;
  state ||= 7;
  rnd();
  rnd();
}

const line = (pts) => pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join('L');

/** Points along a cubic curve. */
export const curve = (a, b, c, d, n = 26) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]);
  });

// Fill and edge of the wood. The paler it is, the less certain the family link.
const WOOD = {
  R: ['#80583a', '#5a3b25'],
  L: ['#b0906c', '#8d6f4e'],
  T: ['#d3c3a6', '#b9a683'],
  G: ['#e6dbc4', '#a8956f'],
};

/** A tapered, slightly crooked limb, `w0` wide at the start and `w1` at the end, with bark. */
export function limb(pts, w0, w1, proof = 'R', wobble = 0.5) {
  const a1 = rnd() * 6;
  const a2 = rnd() * 6;
  const n = pts.length - 1;
  const [fill, edge] = WOOD[proof];
  const p = pts.map(([x, y], i) => {
    const bend = Math.sin((Math.PI * i) / n) * wobble;
    return [x, y + bend * (Math.sin(i * 0.37 + a1) * 3.2 + Math.sin(i * 0.93 + a2) * 1.3)];
  });
  const side = (i, s) => {
    const a = p[Math.max(0, i - 1)];
    const b = p[Math.min(n, i + 1)];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const w = ((w0 + ((w1 - w0) * i) / n) / 2) * (1 + 0.08 * Math.sin(i * 1.5 + a1));
    return [p[i][0] - (dy / len) * w * s, p[i][1] + (dx / len) * w * s];
  };
  const left = p.map((_, i) => side(i, 1));
  const right = p.map((_, i) => side(i, -1)).reverse();
  let h = `<path d="M${line([...left, ...right])}Z" fill="${fill}"/>`;
  h += `<path d="M${line(right)}" fill="none" stroke="${edge}" stroke-width="1" opacity=".6"/>`;
  if (proof === 'R' && w0 > 7 && n > 6) {
    for (let q = 0; q < (n * w0) / 13; q++) {
      const i = Math.floor(rnd() * (n - 5));
      const s = (rnd() - 0.5) * 1.3;
      const dark = rnd() < 0.55;
      h += `<path d="M${line([0, 1, 2, 3].map((t) => side(i + t, s)))}" fill="none" stroke="${dark ? '#54351f' : '#a97f58'}" stroke-width=".9" opacity=".5" stroke-linecap="round"/>`;
    }
  }
  return h;
}

/** A spray of `n` twigs reaching about `r` to the left of 0,0. */
export function twigs(r, n, w, proof) {
  let h = '';
  for (let i = 0; i < n; i++) {
    const a = -0.5 + i / (n - 1 || 1) + (rnd() - 0.5) * 0.2;
    const l = r * (0.6 + rnd() * 0.3);
    const x = -Math.cos(a) * l;
    const y = Math.sin(a) * l * 0.85;
    h += limb(curve([2, 0], [-l * 0.35, 0], [x + l * 0.3, y - Math.sin(a) * l * 0.1], [x, y], 9), w, 0.8, proof, 0.12);
    if (i % 2) {
      const from = Math.sin(a) * l * 0.3;
      h += limb(curve([-l * 0.45, from], [-l * 0.6, from], [x + l * 0.2, y - l * 0.2], [x + l * 0.05, y - l * 0.28], 8), w * 0.5, 0.6, proof, 0.08);
    }
  }
  return h;
}

/* Washes: many thin, ragged, see-through layers of one colour. */
const spread = () =>
  Math.max(-1.7, Math.min(1.7, Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(6.283 * rnd())));

function fray(pts, amount, times) {
  for (let k = 0; k < times; k++) {
    const next = [];
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) * amount * a[2];
      const t = 0.5 + spread() * 0.12;
      next.push(a, [a[0] + (b[0] - a[0]) * t + spread() * d, a[1] + (b[1] - a[1]) * t + spread() * d, a[2] * (0.75 + rnd() * 0.5)]);
    });
    pts = next;
  }
  return pts;
}

export function wash(ctx, x, y, rx, ry, colour, opacity, layers = 24) {
  const ring = Array.from({ length: 9 }, (_, i) => [x + Math.cos(i * 0.698) * rx, y + Math.sin(i * 0.698) * ry, 0.5 + rnd()]);
  const base = fray(ring, 0.3, 2);
  ctx.fillStyle = colour;
  ctx.globalAlpha = opacity;
  for (let i = 0; i < layers; i++) {
    ctx.beginPath();
    fray(base, 0.26, 3).forEach((p, j) => (j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
    ctx.fill();
  }
}

/** Side of a foliage picture, and how far the leaves reach in it. */
export const PUFF = 320;
export const PUFF_R = 131;

/** A clump of foliage as a picture. Its branch enters from the right, 84% across. */
export function foliage(colours, name) {
  seed(name);
  const [main, soft, deep] = colours;
  const r = 130;
  const x = PUFF * 0.84;
  const y = PUFF / 2;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PUFF;
  const ctx = canvas.getContext('2d');
  for (const [dx, dy, a, b, colour, o] of [
    [0.5, -0.02, 0.68, 0.54, soft, 0.026],
    [0.7, -0.2, 0.4, 0.32, main, 0.036],
    [0.3, 0.2, 0.36, 0.26, main, 0.03],
    [0.8, 0.16, 0.3, 0.24, deep, 0.03],
    [0.4, -0.26, 0.28, 0.2, soft, 0.034],
    [0.55, 0.1, 0.2, 0.16, deep, 0.022],
  ]) {
    wash(ctx, x - r * dx, y + r * dy, r * a, r * b, colour, o);
  }
  for (let i = 0; i < 7; i++) {
    const a = 1.7 + rnd() * 2.9;
    wash(ctx, x - r * 0.5 + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.74, 3 + rnd() * 5, 3 + rnd() * 5, colours[i % 3], 0.07, 6);
  }
  return canvas;
}

/** A small painted figure standing at x,y, `h` tall. No face. */
export const figure = (x, y, h, dress, hair = '#5a4334') =>
  `<g transform="translate(${x},${y - h * 0.4}) scale(${h / 135})"><path d="M-9,2C-10,16 -13,24 -12,36M8,2C9,16 7,25 10,37" stroke="#d9a883" stroke-width="7" fill="none" stroke-linecap="round"/><path d="M-14,38h8M8,39h8" stroke="#6b4a3a" stroke-width="6" stroke-linecap="round"/><path d="M-10,-44C-15,-24 -20,-6 -21,5C-8,10 9,10 21,5C20,-7 14,-26 10,-44C4,-47 -4,-47 -10,-44Z" fill="${dress}"/><path d="M-9,-40C-17,-30 -21,-18 -23,-4M9,-40C17,-30 20,-18 22,-3" stroke="#d9a883" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M-18,-60C-21,-82 -10,-92 1,-92C14,-92 21,-80 18,-58C18,-46 12,-42 9,-44L-9,-44C-15,-43 -18,-49 -18,-60Z" fill="${hair}"/><ellipse cx="0" cy="-63" rx="13" ry="15" fill="#e6b994"/><path d="M-14,-66C-12,-80 -2,-82 4,-79C11,-77 14,-72 14,-64C8,-68 4,-73 1,-75C-4,-70 -9,-67 -14,-66Z" fill="${hair}"/></g>`;
