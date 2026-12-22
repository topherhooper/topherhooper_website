// The full tree's other pages: the stories to read through, why each family moved, where everyone
// was in any year, and whose lives overlapped. They draw from the same data as the trees.
// family.js decides when one shows, and calls show() once and again() on every visit.
export function pages({ PEOPLE, PLACES, STORIES, WHY, TREES, JOIN, by, treeOf, esc, years, parts, HOW, link }) {
  const year = (x) => +(String(x.y).match(/\d{4}/) ?? [0])[0];
  const place = (k) => PLACES[k].n.replace(/ \((county|place) not recorded\)/, '');
  const names = (list) => list.map(link).join(', ');
  const last = (p) => p.name.replace(/[,(].*$/, '').replace(/ (Sr|Jr)\.?$/, '').trim().split(' ').pop();
  const label = (tree) => tree.title ?? tree.people.map(last).join(' & ');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---- Stories ---- */
  function stories(into) {
    const list = [...STORIES].sort((a, b) => year(a) - year(b));
    const age = (s) => Math.floor(year(s) / 100) * 100;
    const ages = [...new Set(list.map(age))];
    let h = `<header><h1>Stories</h1><p>${list.length} stories from the family’s records, oldest first. Each one keeps what the record says apart from the guesswork.</p>`;
    h += `<p class="jump">${ages.map((a) => `<button type="button" data-to="${list.findIndex((s) => age(s) === a)}">${a}s</button>`).join('')}</p>`;
    h += `<details class="titles"><summary>All ${list.length} titles</summary><ol>${list.map((s, i) => `<li><button type="button" data-to="${i}"><b>${esc(s.y)}</b> ${esc(s.t)}</button></li>`).join('')}</ol></details></header>`;
    list.forEach((s, i) => {
      const p = by[s.id];
      const tree = treeOf(p);
      h += `<article data-story="${i}"><p class="when">${esc(s.y)}</p><h2>${esc(s.t)}</h2>`;
      h += `<p class="whose">${link(p)}${years(p) ? `, ${esc(years(p))}` : ''}${tree ? ` · <a href="#${tree.id}">${esc(label(tree))} tree</a>` : ''}</p>${parts(s)}</article>`;
    });
    h += `<p class="end"><button type="button" data-to="top">Back to the top</button></p>`;
    into.innerHTML = h;
    into.addEventListener('click', (e) => {
      const to = e.target.closest('[data-to]')?.dataset.to;
      if (to === undefined) return;
      const el = to === 'top' ? into : into.querySelector(`[data-story="${to}"]`);
      el.scrollIntoView(); // at once: a smooth scroll through thirty stories takes too long
    });
  }

  /* ---- Why they moved ---- */
  function moves(into) {
    const list = [...WHY].sort((a, b) => year(a) - year(b));
    let h = `<header><h1>Why they moved</h1><p>${list.length} moves, oldest first, each with the likely reason. Tap one to read it.</p></header>`;
    for (const w of list) {
      h += `<details><summary><b>${esc(w.y)}</b><span>To ${esc(place(w.to))}: ${esc(w.t)}<small>${HOW[w.h].replace(/^./, (c) => c.toUpperCase())}</small></span></summary>`;
      h += `<p class="whose">${names(w.who.map((id) => by[id]))}</p>${parts(w)}`;
      if (year(w)) h += `<p><a href="#map" data-year="${year(w)}">See ${year(w)} on the map</a></p>`;
      h += `</details>`;
    }
    into.innerHTML = h;
    into.addEventListener('click', (e) => {
      const y = e.target.closest('[data-year]')?.dataset.year;
      if (y) when = +y;
    });
  }

  /* ---- Where everyone was ---- */
  // A life runs from a birth year, or a guess at one from the child's or the first place, to a death
  // or 65 years on.
  const born = (p) => p.b ?? (by[p.child] ? born(by[p.child]) - 28 : p.mv?.[0]?.[0]);
  const NOW = new Date().getFullYear();
  const folk = PEOPLE.filter((p) => !p.same && p.mv?.length).map((p) => {
    const from = born(p);
    return { p, from, to: p.when === '' ? NOW : p.d ?? Math.max(from + 65, p.mv.at(-1)[0]) };
  }).filter((f) => f.from); // no year to go by at all: left off the map
  const FIRST = Math.min(...folk.map((f) => f.from));
  const home = (p, y) => p.mv.reduce((at, m) => (m[0] <= y ? m : at), p.mv[0])[1];
  // On the world map the places of one region share a dot.
  const REGIONS = [
    ['Eastern US', -83, 37, (x) => x > -96 && x < -70],
    ['West Coast', -119, 38, (x) => x <= -96 && x > -130],
    ['Norway and Sweden', 10, 60, (x, y) => x > 4 && y > 55],
    ['Oʻahu', -157.9, 21.45, (x) => x < -150],
    ['Guangdong, China', 113.5, 22.5, (x) => x > 100],
    ['Britain and Ulster', -1.5, 52.5, (x, y) => x < 0 && y > 50],
  ];
  const dot = (k, flat) => {
    const { x, y } = PLACES[k];
    const r = flat && REGIONS.find((r) => r[3](x, y));
    return r ? { k: r[0], n: r[0], x: r[1], y: r[2] } : { k, n: place(k), x, y };
  };
  // The same two projections scripts/family-land.mjs drew the land with.
  const RAD = Math.PI / 180;
  function xy(v, lon, lat) {
    const f = lat * RAD;
    if (!v.flat) return [v.tx + v.k * lon * RAD, v.ty - v.k * Math.log(Math.tan(Math.PI / 4 + f / 2))];
    const l = (((lon + 110 + 540) % 360) - 180) * RAD;
    const f2 = f * f;
    const f4 = f2 * f2;
    return [
      v.tx + v.k * l * (0.8707 - 0.131979 * f2 + f4 * (-0.013791 + f4 * (0.003971 * f2 - 0.001529 * f4))),
      v.ty - v.k * f * (1.007226 + f2 * (0.015085 + f4 * (-0.044475 + 0.028874 * f2 - 0.005916 * f4))),
    ];
  }

  const colour = (p) => treeOf(p)?.colours[0] ?? '#5e367c';
  let when = 1837;
  let view = 0;
  let land;
  let playing = 0;
  async function map(into) {
    into.innerHTML = `<header><h1>Where everyone was</h1><p>Slide through the years to see where the family was living.</p></header><p class="say">Drawing the map…</p>`;
    land = await import('./land.js');
    const [W, H] = land.SIZE;
    into.querySelector('.say').outerHTML =
      `<p class="jump">${land.VIEWS.map((v, i) => `<button type="button" data-view="${i}">${esc(v.name)}</button>`).join('')}</p>` +
      `<svg class="land" viewBox="0 0 ${W} ${H}" aria-hidden="true"><path class="shore"/><path class="edges"/><g class="dots"></g></svg>` +
      `<div class="year"><button type="button" class="play">Play</button><input type="range" min="${FIRST}" max="${NOW}" step="1" aria-label="Year"><output></output></div>` +
      `<p class="sum"></p><ul class="there"></ul><p class="key">A bigger dot means more people. A ring is a place that is still a guess. A line is a move in the eighteen years before.</p>`;
    const stop = () => {
      clearInterval(playing);
      playing = 0;
      into.querySelector('.play').textContent = 'Play';
    };
    into.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      const spot = e.target.closest('[data-dot]');
      if (spot) {
        const li = [...into.querySelectorAll('.there li')].find((li) => li.dataset.k === spot.dataset.dot);
        li?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
        li?.animate?.([{ background: '#ece3f5' }, { background: 'transparent' }], 1600);
      } else if (b?.dataset.view) {
        view = +b.dataset.view;
        draw(into);
      } else if (b?.classList.contains('play')) {
        if (playing) return stop();
        if (when >= NOW) when = FIRST;
        b.textContent = 'Pause';
        playing = setInterval(() => {
          if (!into.isConnected || into.hidden || when >= NOW) return stop();
          when += 1;
          tick(into);
        }, 90);
      }
    });
    into.querySelector('input').addEventListener('input', (e) => {
      when = +e.target.value;
      tick(into);
    });
    draw(into);
  }
  function draw(into) {
    const v = land.VIEWS[view];
    into.querySelector('.shore').setAttribute('d', v.land);
    into.querySelector('.edges').setAttribute('d', v.lines);
    for (const b of into.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', +b.dataset.view === view);
    tick(into);
  }
  function tick(into) {
    if (!land || !into.querySelector('.dots')) return; // the land is still on its way
    const v = land.VIEWS[view];
    const [W, H] = land.SIZE;
    const on = ([x, y]) => x > 0 && x < W && y > 0 && y < H;
    const alive = folk.filter((f) => f.from <= when && f.to >= when);
    const groups = new Map();
    for (const { p } of alive) {
      const d = dot(home(p, when), v.flat);
      if (!groups.has(d.k)) groups.set(d.k, { ...d, at: xy(v, d.x, d.y), list: [] });
      groups.get(d.k).list.push(p);
    }
    const all = [...groups.values()].sort((a, b) => b.list.length - a.list.length);
    const shown = all.filter((g) => on(g.at));
    let h = '';
    // Moves of the last eighteen years, fading as they age.
    for (const { p } of alive) {
      p.mv.forEach((m, i) => {
        const age = when - m[0];
        if (!i || age < 0 || age >= 18 || m[1] === p.mv[i - 1][1]) return;
        const a = xy(v, PLACES[p.mv[i - 1][1]].x, PLACES[p.mv[i - 1][1]].y);
        const b = xy(v, PLACES[m[1]].x, PLACES[m[1]].y);
        if (!on(a) && !on(b)) return;
        h += `<line x1="${a[0].toFixed(0)}" y1="${a[1].toFixed(0)}" x2="${b[0].toFixed(0)}" y2="${b[1].toFixed(0)}" stroke="${colour(p)}" opacity="${(1 - age / 18).toFixed(2)}"/>`;
      });
    }
    // Dots, the biggest drawn first so a small one is never hidden under it. Names go where there is room.
    const boxes = [];
    let text = '';
    for (const g of shown) {
      const n = g.list.length;
      const r = 13 + Math.sqrt(n) * 7.5;
      const [x, y] = g.at;
      const tally = {};
      for (const p of g.list) tally[colour(p)] = (tally[colour(p)] ?? 0) + 1;
      const most = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0]; // the family line most of them are in
      const unsure = g.list.every((p) => p.proof === 'T' || p.proof === 'G');
      h += `<circle data-dot="${esc(g.k)}" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(0)}" ${unsure ? `fill="#fbf7ea" fill-opacity="0.7" stroke="${most}" stroke-width="5"` : `fill="${most}" fill-opacity="0.82" stroke="#fbf7ea" stroke-width="3"`}/>`;
      if (n > 1) text += `<text class="n${unsure ? ' unsure' : ''}" x="${x.toFixed(0)}" y="${(y + 11).toFixed(0)}">${n}</text>`;
      const wide = g.n.length * 17;
      const box = [Math.min(Math.max(x - wide / 2, 6), W - wide - 6), y + r + 8, 0, y + r + 44];
      box[2] = box[0] + wide;
      const dots = shown.map((o) => [o.at[0] - 20, o.at[1] - 20, o.at[0] + 20, o.at[1] + 20]);
      if (box[3] < H && ![...boxes, ...dots].some((o) => o[0] < box[2] && o[2] > box[0] && o[1] < box[3] && o[3] > box[1]) && (v.flat || boxes.length < 5)) {
        boxes.push(box);
        text += `<text x="${(box[0] + wide / 2).toFixed(0)}" y="${(box[3] - 8).toFixed(0)}">${esc(g.n)}</text>`;
      }
    }
    into.querySelector('.dots').innerHTML = h + text;
    into.querySelector('input').value = when;
    into.querySelector('output').textContent = when;
    const count = shown.reduce((n, g) => n + g.list.length, 0);
    const spots = new Set(alive.map(({ p }) => home(p, when))).size;
    // A long list of names is folded after the first few.
    const some = (list) => (list.length > 12 ? `${names(list.slice(0, 8))} <details><summary>and ${list.length - 8} more</summary>${names(list.slice(8))}</details>` : names(list));
    const away = alive.length - count;
    into.querySelector('.sum').innerHTML = alive.length
      ? `<b>In ${when}</b>, ${alive.length} known ${alive.length === 1 ? 'ancestor was' : 'ancestors were'} alive${away ? `, ${count} of them on this map` : `, in ${spots} ${spots === 1 ? 'place' : 'places'}`}.`
      : `<b>In ${when}</b>, nobody in the tree has a known place yet.`;
    into.querySelector('.there').innerHTML =
      shown.map((g) => `<li data-k="${esc(g.k)}"><b>${esc(g.n)}</b> ${some(g.list)}</li>`).join('') +
      (away && count ? `<li class="away">${away} more ${away === 1 ? 'was' : 'were'} living somewhere else. The World map shows everyone.</li>` : '');
  }

  /* ---- Whose lives overlapped ---- */
  const dated = (tree) => PEOPLE.filter((p) => treeOf(p) === tree && p.b && !p.same);
  const groups = [...TREES, ...(JOIN ? [JOIN] : [])].filter((t) => dated(t).length).map((t) => [t === JOIN ? 'Since 1900' : label(t), t]);
  let group = 0;
  function lives(into) {
    const [, tree] = groups[group];
    const L = dated(tree).sort((a, b) => b.b - a.b);
    const lo = Math.floor((Math.min(...L.map((p) => p.b)) - 5) / 25) * 25;
    const hi = Math.ceil((Math.max(...L.map((p) => p.d ?? p.b + 65)) + 5) / 25) * 25;
    const x = (y) => ((y - lo) / (hi - lo)) * 100;
    const step = hi - lo > 300 ? 100 : hi - lo > 150 ? 50 : 25;
    let ticks = '';
    for (let t = Math.ceil(lo / step) * step; t < hi; t += step) ticks += `<i style="left:${x(t)}%">${t}</i>`;
    let h = `<header><h1>Whose lives overlapped</h1><p>Each bar runs from birth to death. A bar that fades has no recorded death. People with no birth year are left out.</p>`;
    h += `<p class="jump">${groups.map(([name], i) => `<button type="button" data-group="${i}" aria-pressed="${i === group}">${esc(name)}</button>`).join('')}</p></header>`;
    h += `<div class="axis"><span></span><span class="track">${ticks}</span></div>`;
    for (const p of L) {
      const end = p.d ?? Math.min(p.b + 65, hi);
      const colour = tree.colours[0];
      const fill = p.d ? colour : `linear-gradient(90deg, ${colour}, transparent)`;
      h += `<a class="life" href="#${p.id}"><span>${esc(p.name)}</span><span class="track"><span style="left:${x(p.b)}%;width:${Math.max(0.8, x(end) - x(p.b))}%;background:${fill};opacity:${{ R: 1, L: 0.8, T: 0.55, G: 0.4 }[p.proof] ?? 1}"></span></span></a>`;
    }
    into.innerHTML = h;
    into.onclick = (e) => {
      const g = e.target.closest('[data-group]');
      if (!g) return;
      group = +g.dataset.group;
      lives(into);
    };
  }

  return {
    stories: { name: 'Stories', show: stories },
    moves: { name: 'Moves', show: moves },
    map: { name: 'Map', show: map, again: tick },
    lives: { name: 'Lifetimes', show: lives },
  };
}
