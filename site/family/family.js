// The family page: a grove of painted trees, one for each family line. Tapping a tree opens it,
// with its people along the limbs. Everything shown comes from data.js. On /family/full the same
// page is drawn from the private database instead (full.js), which can add one more tree: JOIN.
import { onAccount } from '/account.js';
import { PUFF, PUFF_R, curve, figure, foliage, limb, rnd, seed, twigs, wash } from './paint.js';
import { forget, mayOpen } from './private.js?2';

const $ = (id) => document.getElementById(id);
const FULL = document.body.classList.contains('full');
const { PEOPLE, KIN, PLACES, STORIES, WHY, JOIN } = await (FULL ? import('./full.js?2').then((m) => m.data) : import('./data.js'));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* People */
const by = Object.fromEntries(PEOPLE.map((p) => [p.id, p]));
for (const p of PEOPLE) p.parents = [];
for (const p of PEOPLE) if (p.child) by[p.child].parents.push(p);
const ORDER = { R: 0, L: 1, T: 2, G: 3 };
/** How sure the whole line down to the trunk is: as sure as its weakest link. */
const sure = (p) => {
  let worst = 'R';
  for (let q = p; q; q = by[q.child]) if (ORDER[q.proof] > ORDER[worst]) worst = q.proof;
  return worst;
};
const above = (p) => p.parents.reduce((n, q) => n + 1 + above(q), 0);
const oldest = (p) => Math.min(p.b ?? 9999, ...p.parents.map(oldest));
const years = (p) => {
  if (p.when !== undefined) return p.when; // said in words, or left unsaid
  const about = p.ca ? 'about ' : '';
  if (p.b && p.d) return `${about}${p.b}–${p.d}`;
  if (p.b) return `born ${about}${p.b}`;
  return p.d ? `died ${about}${p.d}` : '';
};

/* The trees. Which colours a tree has means nothing: they only tell the trees apart. */
const TREES = [
  { id: 'hooper', roots: ['willie'], colours: ['#4fa091', '#93ad62', '#2f8073'] },
  { id: 'ayres-rushing', roots: ['tayresjr', 'sadie'], colours: ['#d0a545', '#b9a655', '#c2723c'] },
  { id: 'hee-yuen', roots: ['kwai', 'rose'], colours: ['#6f9ab8', '#8fa55f', '#52809f'] },
  { id: 'leonard-groves', roots: ['roy', 'vernie'], colours: ['#c4694a', '#b5a35a', '#a84a30'] },
  { id: 'hatlen-lundgren', roots: ['johnh', 'vendla'], colours: ['#8d84bd', '#c39a72', '#6f66a6'] },
  { id: 'miller-fox', roots: ['capp', 'lola'], colours: ['#86a35a', '#a8b56c', '#64843f'] },
  { id: 'reid-reynolds', roots: ['dee', 'dora'], colours: ['#c9704a', '#d99a6c', '#b5532f'] },
  { id: 'thompson-atterbury', roots: ['ellink', 'eva'], colours: ['#b07a9f', '#c08a62', '#94587f'] },
  { id: 'ettling-schmittknecht', roots: ['peter', 'kathsch'], colours: ['#5f8f6a', '#b7b36a', '#3f7a5c'] },
];
// JOIN is a tree of its own, from further down: its limbs lead into the other trees.
const ALL = JOIN ? [JOIN, ...TREES] : TREES;
for (const t of ALL) t.people = t.roots.map((id) => by[id]);
const inTree = (t, p) => {
  for (let q = p; q; q = by[q.child]) if (t.roots.includes(q.id)) return true;
  return false;
};
const treeOf = (p) => TREES.find((t) => inTree(t, p)) ?? (JOIN && inTree(JOIN, p) ? JOIN : undefined);

/* Foliage is painted once per tree, in four versions, and then stamped wherever it is needed. */
const KINDS = 4;
const leaves = (tree) => (tree.leaves ??= Array.from({ length: KINDS }, (_, i) => foliage(tree.colours, `${tree.id} ${i}`)));
/** Stamp foliage of radius r with its branch at x,y; `at` is how far across the branch enters. */
function stamp(ctx, tree, { kind, x, y, r, turn = 0, opacity = 1, at = 0.84 }) {
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.scale(r / PUFF_R, r / PUFF_R);
  ctx.drawImage(leaves(tree)[kind % KINDS], -PUFF * at, -PUFF / 2);
  ctx.restore();
}
/** A canvas w by h, with sharp pixels on sharp screens, and its brush. */
function sheet(w, h, zoom = 1) {
  const canvas = document.createElement('canvas');
  const k = Math.min(2, devicePixelRatio * Math.max(1, zoom));
  canvas.width = Math.ceil(w * k);
  canvas.height = Math.ceil(h * k);
  canvas.style.cssText = `width:${w}px;height:${h}px`;
  const ctx = canvas.getContext('2d');
  ctx.scale(k, k);
  return [canvas, ctx];
}

/* ---- The grove ---- */

const DEG = Math.PI / 180;

/**
 * One tree about `H` tall, standing on the point 0,0 of `into`: leaves, then wood, then a few leaves
 * in front. Its limbs are the first five generations.
 */
function plant(into, tree, H, zoom) {
  seed(tree.id);
  const trunkH = H * 0.23;
  let wood = '';
  const back = [];
  const front = [];
  let v = 0;
  let count = 0;
  const tally = (people, g) =>
    people.forEach((p) => {
      count++;
      if (g < 4) tally(p.parents, g + 1);
    });
  tally(tree.people, 0);
  const full = Math.min(1.55, Math.max(0.95, (22 / count) ** 0.3)); // small families get rounder leaves
  const turned = (a) => -a + (rnd() - 0.5) * 50 * DEG;

  const grow = (p, x, y, a0, a1, len, w, g, from) => {
    const a = (a0 + a1) / 2 + (rnd() - 0.5) * 0.2;
    const proof = sure(p);
    const l = len * (0.88 + rnd() * 0.24);
    const X = x - Math.cos(a) * l;
    const Y = y + Math.sin(a) * l;
    const w1 = Math.max(1.3, w * 0.6);
    const path = curve([x, y], [x - Math.cos(from) * l * 0.4, y + Math.sin(from) * l * 0.4], [X + Math.cos(a) * l * 0.35, Y - Math.sin(a) * l * 0.35], [X, Y], 14);
    const own = limb(path, w, w1, proof, 0.45);
    if (p.parents.length && g < 4) {
      const share = p.parents.map((q) => Math.sqrt(1 + above(q)) + 1.2);
      const sum = share.reduce((m, s) => m + s, 0);
      const fan = Math.max((a1 - a0) * 1.05, 46 * DEG);
      let c = a - fan / 2;
      p.parents.forEach((q, i) => {
        const e = c + (fan * share[i]) / sum;
        grow(q, X, Y, c, e, len * 0.76, w1, g + 1, a);
        c = e;
      });
      back.push({ kind: v++, x: X, y: Y, r: H * (g ? 0.13 : 0.115) * full, turn: turned(a), at: 0.72 });
    } else {
      const r = H * (0.135 + Math.min(0.05, 0.012 * Math.sqrt(1 + above(p)))) * full;
      back.push({ kind: v++, x: X, y: Y, r, turn: turned(a), at: 0.72 });
      if (rnd() < 0.6) {
        front.push({ kind: v++, x: X - Math.cos(a) * r * 0.2, y: Y + Math.sin(a) * r * 0.2, r: r * 0.75, turn: turned(a), opacity: 0.5, at: 0.72 });
      }
      wood += `<g transform="translate(${X.toFixed(1)},${Y.toFixed(1)}) rotate(${(-a / DEG).toFixed(1)})">${twigs(r * 0.55, 3, Math.min(w1, 2.2), proof)}</g>`;
    }
    wood = own + wood;
  };

  // One person's tree has them as the trunk; a couple are its first two limbs.
  const first = tree.people.length > 1 ? tree.people : tree.people[0].parents;
  const w = H * 0.075;
  const share = first.map((p) => Math.sqrt(1 + above(p)) + 1.5);
  const sum = share.reduce((m, s) => m + s, 0);
  const wide = 100 * DEG;
  let c = -wide / 2;
  first.forEach((p, i) => {
    const e = c + (wide * share[i]) / sum;
    grow(p, -trunkH, 0, c, e, H * 0.23, w * 0.64, 0, 0);
    c = e;
  });
  const lean = (rnd() - 0.5) * H * 0.05;
  const trunk = limb(curve([0, lean], [-trunkH * 0.4, lean], [-trunkH * 0.7, 0], [-trunkH - w * 0.3, 0], 9), w * 1.25, w * 0.74, 'R', 0.3);
  const feet = [-1, -0.35, 0.4, 1]
    .map((d) => limb(curve([5 + rnd() * 3, lean + d * w * 1.05], [0, lean + d * w * 0.75], [-w * 0.5, lean + d * w * 0.45], [-w * 1.3, lean + d * w * 0.24], 6), w * 0.12, w * 0.3, 'R', 0.1))
    .join('');
  let grass = '';
  for (let i = 0; i < 13; i++) {
    const y = (rnd() - 0.5) * w * 4.4;
    const h = 4 + rnd() * H * 0.022;
    grass += `<path d="M6,${y - 1.5}Q${-h * 0.5},${y + (rnd() - 0.5) * 3} ${-h},${y + (rnd() - 0.5) * 7}Q${-h * 0.4},${y + 2} 6,${y + 1.5}Z" fill="${['#7d9c4c', '#93ad5e', '#688a3f'][i % 3]}" opacity=".75"/>`;
  }
  // Limbs grow to the left, so everything is turned to grow up.
  const crown = (stamps) => {
    const [canvas, ctx] = sheet(H * 1.5, H * 1.3, zoom);
    canvas.style.left = `${-H * 0.75}px`;
    canvas.style.top = `${-H * 1.25}px`;
    ctx.translate(H * 0.75, H * 1.25);
    ctx.rotate(90 * DEG);
    for (const s of stamps) stamp(ctx, tree, s);
    return canvas;
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('width', 1);
  svg.setAttribute('height', 1);
  svg.innerHTML = `<g transform="rotate(90)">${feet}${trunk}${wood}${grass}</g>`;
  into.append(crown(back), svg, crown(front));
}

// Where each tree stands: x, the ground under it, and its height. Drawn for three widths. `sky` is
// the room above them for the page's title.
const SCENES = {
  phone: {
    w: 412, h: 2080, sky: 160, figures: [350, 478, 44],
    at: { 'ayres-rushing': [190, 440, 330], 'hee-yuen': [108, 710, 180], 'hatlen-lundgren': [306, 725, 180], 'leonard-groves': [306, 1010, 190], hooper: [106, 1015, 200], 'thompson-atterbury': [206, 1420, 325], 'reid-reynolds': [106, 1680, 180], 'miller-fox': [306, 1690, 180], 'ettling-schmittknecht': [206, 1990, 235] },
  },
  tablet: {
    w: 820, h: 1580, sky: 110, figures: [412, 1198, 52],
    at: { 'hee-yuen': [135, 330, 210], 'leonard-groves': [420, 320, 255], 'miller-fox': [690, 335, 215], hooper: [186, 745, 300], 'ayres-rushing': [580, 805, 360], 'thompson-atterbury': [225, 1210, 325], 'ettling-schmittknecht': [610, 1180, 275], 'reid-reynolds': [230, 1495, 200], 'hatlen-lundgren': [585, 1490, 205] },
  },
  desk: {
    w: 1440, h: 1040, sky: 96, figures: [752, 1008, 56],
    at: { 'miller-fox': [390, 392, 225], 'hatlen-lundgren': [655, 400, 215], 'leonard-groves': [905, 385, 255], 'hee-yuen': [1125, 412, 205], 'reid-reynolds': [1315, 395, 205], hooper: [198, 880, 315], 'ayres-rushing': [560, 945, 400], 'ettling-schmittknecht': [890, 880, 280], 'thompson-atterbury': [1215, 940, 385] },
  },
};

let shown = null;
function grove() {
  const box = $('grove');
  const width = box.clientWidth;
  if (!width) return;
  const name = width < 640 ? 'phone' : width < 1080 ? 'tablet' : 'desk';
  const scene = SCENES[name];
  const k = width / scene.w;
  const height = scene.h + scene.sky;
  box.style.height = `${height * k}px`;
  $('scene').style.transform = `scale(${k})`;
  box.style.setProperty('--small', Math.max(1, 1 / k)); // names never shrink with the picture
  if (shown === name) return;
  shown = name;

  const canvas = $('ground');
  canvas.width = scene.w;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  seed('ground');
  wash(ctx, scene.w * 0.35, 60, scene.w * 0.45, 90, '#a9d3dc', 0.02);
  wash(ctx, scene.w * 0.8, 120, scene.w * 0.35, 80, '#a9d3dc', 0.018);
  const stands = TREES.map((t) => {
    const [x, y, h] = scene.at[t.id];
    return [t, x, y + scene.sky, h];
  }).sort((a, b) => a[2] - b[2]);
  for (const [, x, y, h] of stands) {
    wash(ctx, x, y + 16, h * 0.75, h * 0.12 + 18, '#a9c06d', 0.022);
    wash(ctx, x + h * 0.1, y + 10, h * 0.42, h * 0.05 + 7, '#7d9c4c', 0.024);
  }
  wash(ctx, scene.w * 0.5, height - 30, scene.w * 0.62, 60, '#a9c06d', 0.02);

  const list = $('trees');
  list.replaceChildren();
  const [fx, fy, fh] = scene.figures;
  const [one, two] = JOIN?.kids ?? [];
  $('figures').innerHTML = figure(fx, fy + scene.sky, fh, '#b9678f', one?.hair) + figure(fx + fh * 0.55, fy + scene.sky + 3, fh * 0.77, '#6fa596', two?.hair);
  const todo = stands.map(([tree, x, y, h]) => {
    const li = document.createElement('li');
    li.style.cssText = `left:${x}px;top:${y}px`;
    li.innerHTML = `<a href="#${tree.id}"><span class="paint" aria-hidden="true"></span><span class="hit" style="width:${h * 0.9}px;height:${h}px"></span><span class="names">${tree.people
      .map((p) => `<b>${esc(p.name)}</b>`)
      .join(' ')}<small>back to ${Math.min(...tree.people.map(oldest))}</small></span></a>`;
    list.append(li);
    return () => {
      plant(li.querySelector('.paint'), tree, h, k);
      li.classList.add('grown');
    };
  });
  if (JOIN) {
    // The two figures open the tree that joins the others.
    const li = document.createElement('li');
    li.className = 'kids';
    li.style.cssText = `left:${Math.min(fx + fh * 0.27, scene.w - 74 / k)}px;top:${fy + scene.sky}px`;
    li.innerHTML = `<a href="#${JOIN.id}"><span class="hit" style="width:${fh * 1.5}px;height:${fh * 1.1}px"></span><span class="names"><b>${esc(JOIN.sign[0])}</b><small>${esc(JOIN.sign[1])}</small></span></a>`;
    list.append(li);
  }
  // One tree at a time, so the page is usable while they are painted.
  const next = () => {
    if (shown !== name) return;
    todo.shift()?.();
    if (todo.length) setTimeout(next);
  };
  next();
}

/* ---- One tree, opened ---- */

let tree = null;
let picked = null;
let open = new Set();
let spots = {};
const storied = new Set([...STORIES.map((s) => s.id), ...WHY.flatMap((w) => w.who)]);

function layout() {
  const small = innerWidth < 700;
  const col = small ? 154 : 226;
  const near = small ? 104 : 112; // two parents of one person: their names point away from each other
  const far = small ? 142 : 150;
  const trunk = tree.kids ? (small ? 40 : 150) : small ? 38 : 90; // room for the children to stand on it
  const places = {};
  let y = 90;
  let deep = 0;
  let last = null;
  const put = (p, g, isLow) => {
    deep = Math.max(deep, g);
    const up = open.has(p.id) ? p.parents : [];
    let Y;
    if (up.length) {
      const ys = up.map((q, i) => put(q, g + 1, i > 0));
      Y = (ys[0] + ys[ys.length - 1]) / 2;
    } else {
      if (last) y += last.child === p.child && last.with !== undefined === (p.with !== undefined) && isLow ? near : far;
      Y = y;
      last = p;
    }
    places[p.id] = { p, g, y: Y, low: isLow };
    return Y;
  };
  tree.people.forEach((p, i) => put(p, 0, i > 0));
  const width = Math.max($('box').clientWidth, 150 + (deep + 1) * col + trunk);
  for (const s of Object.values(places)) s.x = width - trunk - (s.g + 1) * col;
  const root = tree.people.map((p) => places[p.id].y);
  return { places, col, width, fork: [width - trunk, (root[0] + root[root.length - 1]) / 2], height: Math.max($('box').clientHeight - 4, y + 100) };
}

function draw(keep) {
  const box = $('box');
  const before = keep && spots[keep] && [spots[keep].x - box.scrollLeft, spots[keep].y - box.scrollTop];
  const { places, col, width, fork, height } = layout();
  const drop = (height - (Math.max(...Object.values(places).map((s) => s.y)) + 100)) / 2; // centre a small tree
  if (drop > 0) {
    for (const s of Object.values(places)) s.y += drop;
    fork[1] += drop;
  }
  spots = places;
  const back = [];
  let wood = '';
  let html = '';
  for (const { p, g, x, y, low } of Object.values(places)) {
    const from = places[p.child] ?? { x: fork[0], y: fork[1] };
    const proof = sure(p);
    const w0 = Math.max(4, 26 * 0.72 ** g);
    const w1 = Math.max(3, 26 * 0.72 ** (g + 1));
    seed(p.id);
    const bend = (from.x - x) * 0.5;
    wood = limb(curve([from.x + 3, from.y], [from.x - bend, from.y], [x + bend, y], [x, y], 30), w0, w1, proof) + wood;
    const hidden = open.has(p.id) ? 0 : above(p);
    const kind = Math.floor(rnd() * KINDS);
    if (hidden) {
      const r = 62 + Math.min(26, Math.sqrt(hidden) * 5);
      back.push({ kind, x: x + 6, y, r });
      wood += `<g transform="translate(${x},${y})">${twigs(r * 0.8, 6, w1 * 0.8, proof)}</g>`;
    } else if (!p.parents.length) {
      back.push({ kind, x: x + 4, y, r: 34 });
      wood += `<g transform="translate(${x},${y})">${twigs(26, 3, w1 * 0.7, proof)}</g>`;
    }
    // The last word and the story mark stay on one line.
    const words = esc(p.name).split(' ');
    const mark = storied.has(p.id) ? '<i class="has" title="Has a story"></i>' : '';
    const name = `${words.slice(0, -1).join(' ')} <span class="last">${words[words.length - 1]}${mark}</span>`;
    html += `<button class="who${low ? ' low' : ''}${picked === p ? ' on' : ''}" data-who="${p.id}" style="left:${x + 4}px;top:${y}px;width:${col - 24}px"><span class="tag"><b>${name}</b><small>${esc(years(p))}</small></span></button>`;
    if (p.parents.length) {
      html += hidden
        ? `<button class="more" data-open="${p.id}" aria-expanded="false" style="left:${x - 44}px;top:${y}px" aria-label="Show the parents of ${esc(p.name)}, ${hidden} more people">+${hidden}</button>`
        : `<button class="less" data-open="${p.id}" aria-expanded="true" style="left:${x}px;top:${y}px" aria-label="Hide the parents of ${esc(p.name)}">–</button>`;
    }
  }
  seed(`${tree.id} trunk`);
  const run = width - fork[0];
  const trunk = limb(curve([width + 6, fork[1] + 5], [width - run * 0.4, fork[1] + 5], [width - run * 0.6, fork[1]], [fork[0] - 4, fork[1]], 14), 26 + run * 0.12, 27, 'R', run / 180);
  $('plane').style.cssText = `width:${width}px;height:${height}px`;
  let kids = '';
  (tree.kids ?? []).forEach((kid, i) => {
    const gap = run < 100 ? 22 : 38;
    const x = fork[0] + (run < 100 ? 8 : run * 0.3);
    kids += figure(x + i * gap, fork[1] - 14 - i * 2, kid.h, kid.dress, kid.hair);
    // The first name goes above the two of them and the second below, so neither runs off the edge.
    html += `<span class="kid${i ? ' low' : ''}" style="left:${x + gap / 2}px;top:${fork[1]}px">${esc(kid.name)}</span>`;
  });
  $('plane').innerHTML = `<svg width="${width}" height="${height}" aria-hidden="true">${wood}${trunk}${kids}</svg>${html}`;
  // Each clump is its own small canvas: one for the whole tree could be too big for a phone.
  $('plane').prepend(
    ...back.map((s) => {
      const size = s.r * 2.5;
      const [canvas, ctx] = sheet(size, size);
      canvas.style.left = `${s.x - size * 0.84}px`;
      canvas.style.top = `${s.y - size / 2}px`;
      stamp(ctx, tree, { ...s, x: size * 0.84, y: size / 2 });
      return canvas;
    }),
  );
  if (before) {
    box.scrollLeft = spots[keep].x - before[0];
    box.scrollTop = spots[keep].y - before[1];
  } else {
    box.scrollLeft = width;
    box.scrollTop = fork[1] - box.clientHeight / 2;
  }
  $('all').textContent = everyoneOpen() ? 'Close the branches' : 'Show everyone';
}

const members = () => PEOPLE.filter((p) => inTree(tree, p) && p.parents.length);
const everyoneOpen = () => members().every((p) => open.has(p.id));
function startOpen() {
  open = new Set();
  const levels = innerWidth < 700 ? 1 : 2;
  const go = (p, g) => {
    if (g >= levels || !p.parents.length) return;
    open.add(p.id);
    p.parents.forEach((q) => go(q, g + 1));
  };
  tree.people.forEach((p) => go(p, tree.people.length > 1 ? 0 : -1));
}
function centre(id, smooth) {
  const s = spots[id];
  const box = $('box');
  if (s) box.scrollTo({ left: s.x + 80 - box.clientWidth / 2, top: s.y - box.clientHeight / 2, behavior: smooth && !calm ? 'smooth' : 'auto' });
}

/* ---- What is known about one person ---- */

const PROOF = {
  R: (child) => `A record names them as a parent of ${child}.`,
  L: (child) => `Likely a parent of ${child}: the evidence fits, but no single record says so.`,
  T: (child) => `Family trees make them a parent of ${child}.`,
  G: (child) => `A best guess at a parent of ${child}.`,
};
const HOW = { S: 'a strong guess', F: 'a good guess', D: 'a guess backed by a letter', G: 'a guess', P: 'from a published study', R: 'on record' };
const parts = (x) =>
  [['On record', x.r], ['The setting', x.p], ['Best guess', x.g]]
    .filter(([, text]) => text)
    .map(([title, text]) => `<p><b>${title}.</b> ${esc(text)}</p>`)
    .join('') +
  (x.s?.length ? `<p class="from">${x.s.map(([name, url]) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(name)}</a>`).join(', ')}</p>` : '');
const link = (p) => `<a href="#${p.id}">${esc(p.name)}</a>`;

function card() {
  const p = picked;
  $('card').hidden = !p;
  $('open').classList.toggle('reading', !!p);
  if (!p) return;
  const places = [...new Set((p.mv ?? []).map(([, k]) => PLACES[k].n.replace(' (county not recorded)', '').replace(' (place not recorded)', '')))];
  let h = `<h2 tabindex="-1">${esc(p.name)}</h2>`;
  if (years(p)) h += `<p class="years">${esc(years(p)).replace(/^./, (c) => c.toUpperCase())}</p>`;
  if (places.length) h += `<p class="places">${places.map(esc).join(' <span aria-label="then">→</span> ')}</p>`;
  if (p.note) h += `<p>${esc(p.note)}</p>`;
  for (const s of STORIES.filter((s) => s.id === p.id)) h += `<details><summary>${esc(s.t)}<small>${esc(s.y)}</small></summary>${parts(s)}</details>`;
  for (const w of WHY.filter((w) => w.who.includes(p.id))) {
    h += `<details><summary>Why ${esc(PLACES[w.to].n)}? ${esc(w.t)}<small>${esc(w.y)}, ${HOW[w.h]}</small></summary>${parts(w)}</details>`;
  }
  const rows = [];
  if (p.with) rows.push(['Married', link(by[p.with])]);
  else if (p.child) {
    const other = by[p.child].parents.filter((q) => q !== p);
    if (other.length) rows.push(['With', other.map(link).join(', ')]);
  }
  if (p.child) rows.push(['Child', link(by[p.child])]);
  if (p.parents.length) rows.push(['Parents', p.parents.map(link).join('<br>')]);
  for (const k of KIN.filter((k) => k.of === p.id)) {
    rows.push([k.rel, `${k.ref ? link(by[k.ref]) : esc(k.name)}${k.y ? `, ${k.y}` : ''}${k.note ? `<small>${esc(k.note)}</small>` : ''}`]);
  }
  const twin = PEOPLE.find((q) => q !== p && (q.same === p.id || p.same === q.id));
  if (twin) rows.push(['Also here', `<a href="#${twin.id}">Her other place in this tree</a>`]);
  if (rows.length) h += `<dl>${rows.map(([t, d]) => `<dt>${esc(t)}</dt><dd>${d}</dd>`).join('')}</dl>`;
  if (p.child) h += `<p class="proof"><i class="${p.proof}"></i>${esc(PROOF[p.proof](by[p.child].name))}</p>`;
  $('about').innerHTML = h;
  $('card').scrollTop = 0;
}

/* ---- Getting around. The address says what is open, so Back and shared links work. ---- */

// The full tree has more pages beside the trees (more.js), and a row of links between them all.
const more = FULL ? (await import('./more.js')).pages({ PEOPLE, PLACES, STORIES, WHY, TREES, JOIN, by, treeOf, esc, years, parts, HOW, link }) : {};
const LINKS = [[JOIN?.id, 'Tree'], ...Object.entries(more).map(([id, page]) => [id, page.name])];
// Each page is drawn once and kept, and remembers how far down it was read, so Back from a person
// returns to the same story. Following a link to a page starts it from the top.
const read = {};
let reading = null;
addEventListener('scroll', () => reading && (read[reading] = scrollY), { passive: true });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (a) delete read[a.hash.slice(1)];
});
function links(now) {
  for (const nav of document.querySelectorAll('.pages')) {
    nav.innerHTML = LINKS.map(([id, name]) => `<a href="#${id}"${id === now ? ' aria-current="page"' : ''}>${name}</a>`).join('');
  }
}

let arrived = false; // false only while the page first loads
function go() {
  const id = decodeURIComponent(location.hash.slice(1));
  const page = more[id];
  reading = null;
  if ($('more')) $('more').hidden = !page;
  if (page) {
    tree = picked = null;
    $('open').hidden = $('home').hidden = true;
    document.body.classList.remove('inside');
    document.title = `${page.name} · topherhooper.com`;
    links(id);
    let box;
    for (const el of $('page').children) {
      el.hidden = el.dataset.page !== id;
      if (!el.hidden) box = el;
    }
    if (!box) {
      box = $('page').appendChild(Object.assign(document.createElement('div'), { className: id }));
      box.dataset.page = id;
      page.show(box);
    }
    page.again?.(box);
    scrollTo(0, read[id] ?? 0);
    reading = id;
    return;
  }
  // Someone who is in the open tree is shown there, even if a smaller tree has them too.
  const next = ALL.find((t) => t.id === id) ?? (by[id] && (tree && inTree(tree, by[id]) ? tree : treeOf(by[id])));
  const was = tree;
  if (FULL) links(JOIN.id);
  if (!next) {
    tree = picked = null;
    $('open').hidden = true;
    $('home').hidden = false;
    document.body.classList.remove('inside');
    document.title = 'Family · topherhooper.com';
    grove();
    if (was) {
      const a = document.querySelector(`#trees a[href="#${was.id}"]`);
      a?.scrollIntoView({ block: 'center' });
      a?.focus({ preventScroll: true });
    }
    return;
  }
  $('home').hidden = true;
  $('open').hidden = false;
  document.body.classList.add('inside');
  picked = by[id] ?? null;
  if (tree !== next) {
    tree = next;
    startOpen();
    $('title').textContent = tree.title ?? tree.people.map((p) => p.name).join(' and ');
    scrollTo(0, 0);
  }
  for (let q = picked && by[picked.child]; q; q = by[q.child]) open.add(q.id);
  document.title = `${picked ? picked.name : $('title').textContent} · topherhooper.com`;
  card();
  const inPlace = was === tree && picked && spots[picked.id];
  draw(inPlace ? picked.id : null);
  if (picked) centre(picked.id, was === tree);
  if (was !== tree && arrived) $('back').focus({ preventScroll: true });
}

$('plane').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || dragged) return;
  const id = b.dataset.open;
  if (!id) {
    location.hash = b.dataset.who;
    return;
  }
  if (!open.delete(id)) open.add(id);
  draw(id);
  const box = $('box');
  if (open.has(id)) box.scrollTo({ left: spots[id].x - box.clientWidth * 0.66, top: spots[id].y - box.clientHeight / 2, behavior: calm ? 'auto' : 'smooth' });
  $('plane').querySelector(`[data-open="${id}"]`).focus({ preventScroll: true });
});
// Drag with a mouse to look around; touch screens already scroll.
let dragged = false;
$('box').addEventListener('pointerdown', (e) => {
  dragged = false;
  if (e.pointerType !== 'mouse' || e.button) return;
  const box = $('box');
  const from = [e.clientX, e.clientY, box.scrollLeft, box.scrollTop];
  const move = (m) => {
    if (!dragged && Math.hypot(m.clientX - from[0], m.clientY - from[1]) < 5) return;
    dragged = true;
    box.scrollLeft = from[2] + from[0] - m.clientX;
    box.scrollTop = from[3] + from[1] - m.clientY;
  };
  const end = () => {
    setTimeout(() => (dragged = false)); // after the click this drag ends with
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', end);
    removeEventListener('pointercancel', end);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', end);
  addEventListener('pointercancel', end);
});
$('all').addEventListener('click', () => {
  if (everyoneOpen()) startOpen();
  else for (const p of members()) open.add(p.id);
  draw();
});
$('close').addEventListener('click', () => {
  const id = picked.id;
  history.pushState(null, '', `#${tree.id}`);
  picked = null;
  card();
  draw(id);
  $('plane').querySelector(`[data-who="${id}"]`)?.focus({ preventScroll: true });
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && picked) $('close').click();
});
addEventListener('hashchange', go);
let wide = innerWidth;
addEventListener('resize', () => {
  if (innerWidth === wide) return;
  wide = innerWidth;
  if (tree) draw(picked?.id);
  else grove();
});
if (JOIN && !location.hash) history.replaceState(null, '', `#${JOIN.id}`); // the full tree opens on the whole family
go();
arrived = true;
document.documentElement.dataset.family = 'ready'; // for guard.js

/* The full tree, living people included, is for people on its list. See private.js. */
let turn = 0;
if ($('full')) {
  onAccount(async (name) => {
    const mine = ++turn;
    forget();
    $('full').hidden = true;
    const may = name !== null && (await mayOpen().catch(() => false));
    if (mine === turn) $('full').hidden = !may;
  });
}
