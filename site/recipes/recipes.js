// The recipe shelf at topherhooper.com/recipes: the contents by book on the left, the recipe
// beside it. Recipes are added, noted and cooked through Claude, and the Recipes sheet is where
// they are kept; scripts/recipes-sync.mjs copies the sheet into the database this page reads.
// The one thing the page writes is how we organize them: groups, which are shared, and each
// person's own stars and labels.
import { onAccount } from '/account.js';
import * as store from '/recipes/store.js';
import { ANY_TIME, FEEDS, SORTS, TIMES, allLabels, choices, cookLink, filtersOn, groupsOf, ingredients, inkOf, listed, mins, named, noFilters, steps, toggled, withMarks } from '/recipes/shelf.js';

const app = document.getElementById('app');
const wide = matchMedia('(min-width: 821px)');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let data = null; // { synced, books, recipes } once the shelf has opened
const f = noFilters();
let sort = 'book';
// Whether the filters are folded away is remembered on this device. They start open where
// there is room for them and folded on a phone.
let folded = (localStorage.getItem('recipes.filters') ?? (wide.matches ? 'open' : 'folded')) === 'folded';
const full = new Map(); // id → { ingredients, steps, notes }
const photos = new Map(); // id → address of the big photo
const small = new Map(); // id → address of the small one beside the list

const say = (title, text = '') => (app.innerHTML = `<div class="say">${title ? `<h1>${esc(title)}</h1>` : ''}<p role="status">${esc(text)}</p></div>`);
const day = (iso) => (/^\d{4}-\d\d-\d\d/.test(iso) ? new Date(iso.slice(0, 10) + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : iso);

const thumb = (r) =>
  small.has(r.id)
    ? `<img class="thumb" src="${small.get(r.id)}" alt="">`
    : `<span class="thumb" ${r.photo ? `data-thumb="${esc(r.id)}"` : ''} style="--c:${inkOf(r.book)}">${r.photo ? '' : esc(r.title.slice(0, 1))}</span>`;
const line = (r) => [r.course, mins(r.total), r.serves && `feeds ${r.serves}`].filter(Boolean).join(' · ');

function side(open) {
  const runs = listed(data.recipes, f, sort);
  const found = new Set(runs.flatMap((run) => run.recipes)).size;
  const offer = choices(data.recipes, f);
  const on = filtersOn(f);
  const row = (r) =>
    `<a class="row" href="#${esc(r.id)}" style="--c:${inkOf(r.book)}" ${r.id === open ? 'aria-current="true"' : ''}>${thumb(r)}<span><b>${r.star ? '<i class="starred" title="Starred">★</i>' : ''}${esc(r.title)}</b><span>${esc(line(r))}</span></span></a>`;
  const max = TIMES[f.time];
  return `<nav class="side" aria-label="Recipes">
    <div class="find">
      <div class="first">
        <input id="q" type="search" placeholder="Search a dish, an ingredient, a book" value="${esc(f.q)}" aria-label="Search">
        <button class="fold" type="button" data-fold aria-expanded="${!folded}" aria-controls="filters">Filters${on ? `<b>${on}</b>` : ''}</button>
      </div>
      <div id="filters" ${folded ? 'hidden' : ''}>
        <div class="courses"><button class="course star" type="button" data-star aria-pressed="${f.star}" ${offer.starred || f.star ? '' : 'disabled'}>★ Starred<small>${offer.starred}</small></button></div>
        ${
          offer.courses.length
            ? `<div class="courses"><button class="course" type="button" data-course="" aria-pressed="${!f.course}">All<small>${offer.all}</small></button>${offer.courses
                .map((c) => `<button class="course" type="button" data-course="${esc(c.name)}" aria-pressed="${f.course === c.name}" ${c.n || f.course === c.name ? '' : 'disabled'}>${esc(c.name)}<small>${c.n}</small></button>`)
                .join('')}</div>`
            : ''
        }
        <div class="dial"><label class="name" for="time">Ready in <b>${max ? mins(max) + ' or less' : 'any time'}</b></label><input id="time" type="range" min="0" max="${ANY_TIME}" step="1" value="${f.time}"></div>
        <div class="dial"><span class="name">Feeds <b>${f.serves ? f.serves + ' or more' : 'any number'}</b></span><div class="pick">${FEEDS.map((n) => `<button type="button" data-serves="${n}" aria-pressed="${f.serves === n}">${n ? n + '+' : 'Any'}</button>`).join('')}</div></div>
        ${offer.labels.length ? `<div class="mains" aria-label="Labels"><i>Labels</i>${offer.labels.map((l) => `<button class="main" type="button" data-label="${esc(l.name)}" aria-pressed="${f.label === l.name}">${esc(l.name)}<small>${l.n}</small></button>`).join('')}</div>` : ''}
        ${offer.mains.length ? `<div class="mains" aria-label="Made with"><i>Made with</i>${offer.mains.map((m) => `<button class="main" type="button" data-main="${esc(m.name)}" aria-pressed="${f.main === m.name}">${esc(m.name)}<small>${m.n}</small></button>`).join('')}</div>` : ''}
      </div>
    </div>
    <div class="tally"><span><b>${found}</b> of ${data.recipes.length} ${on || f.q ? '<button type="button" data-clear>Clear</button>' : ''}</span>
      <select id="sort" aria-label="Sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${sort === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="list">${
      runs
        .map((run) => `${run.heading ? `<p class="book" style="--c:${run.kind === 'book' ? inkOf(run.heading) : 'var(--ink)'}">${esc((run.kind === 'book' && data.books?.[run.heading]?.title) || run.heading)}<small>${run.recipes.length}</small></p>` : ''}${run.recipes.map(row).join('')}`)
        .join('') ||
      '<p class="nothing"><b>Nothing fits all of that.</b>Take one of the choices off.</p>'
    }</div>
  </nav>`;
}

function page(r) {
  if (!r) return '<div class="page"><p class="nothing">Pick a recipe from the list.</p></div>';
  const more = full.get(r.id);
  const book = data.books?.[r.book];
  const sides = r.course === 'Main' ? data.recipes.filter((s) => s.course === 'Side').slice(0, 8) : [];
  const facts = [
    r.total && [mins(r.total), 'start to table'],
    r.hands && [mins(r.hands), 'hands on'],
    r.serves && [r.serves, 'feeds'],
    r.cooked ? [day(r.cooked).replace(/, \d{4}$/, ''), 'last cooked'] : ['Never', 'cooked yet'],
  ].filter(Boolean);
  return `<article class="page" style="--c:${inkOf(r.book)}">
    <a class="back" href="#">← All recipes</a>
    ${r.photo ? `<img class="photo" id="photo" ${photos.has(r.id) ? `src="${photos.get(r.id)}"` : ''} alt="">` : '<div class="photo none"></div>'}
    <div class="inside">
      <div class="top">
        <div>
          <div class="kickrow"><span class="kicker">${esc(r.course)}</span><button class="star" type="button" data-toggle-star aria-pressed="${r.star}">${r.star ? '★ Starred' : '☆ Star'}</button></div>
          <h1>${esc(r.title)}</h1>
          <p class="from">${esc(book?.title || r.book)}${book?.author ? ` by ${esc(book.author)}` : ''}${r.page ? `, page ${esc(r.page)}` : ''}${r.checked ? '' : ' <span class="flag">Not checked against the book yet</span>'}</p>
          <div class="facts">${facts.map(([big, under]) => `<div><b>${esc(big)}</b>${under}</div>`).join('')}</div>
        </div>
        <div><a class="cook" href="${esc(cookLink(r))}" target="_blank" rel="noopener">Cook this with Claude →</a><p class="cooknote">Opens a chat with the recipe card, timers and alarms.</p></div>
      </div>
      ${
        more
          ? `<div class="cols">
        <section><h2>Ingredients</h2><ul class="ings">${ingredients(more.ingredients)
          .map((g) => ('group' in g ? `<li class="group">${esc(g.group)}</li>` : `<li><span class="amt">${esc(g.amount)}</span><span>${esc(g.item)}${g.note ? `<span class="note">, ${esc(g.note)}</span>` : ''}</span></li>`))
          .join('')}</ul></section>
        <section><h2>Steps</h2><ol class="steps">${steps(more.steps).map((s, i) => `<li><span class="n">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol>
          ${more.notes ? `<div class="said"><h2>Notes</h2><p>${esc(more.notes)}</p></div>` : ''}</section>
      </div>`
          : `<p class="nothing" role="status">${more === null ? 'This recipe didn’t open. Reload the page to try again.' : 'Opening…'}</p>`
      }
      <div class="organize">
        <h2>Organize</h2>
        ${wrong ? `<p class="wrong" role="alert">${esc(wrong)}</p>` : ''}
        ${shelfOf('group', 'Groups', r.groups, [], groupsOf(data.recipes), 'a group')}
        ${shelfOf('label', 'My labels', r.labels, r.tags ?? [], allLabels(data.recipes), 'a label')}
        <p class="whose">Groups are shared with everyone on the shelf. Stars and labels are yours alone.</p>
      </div>
      ${sides.length ? `<div class="with"><h2>Sides on the shelf</h2><ul class="sides">${sides.map((s) => `<li><a href="#${esc(s.id)}">${thumb(s)}<span>${esc(s.title)}<small>${esc(mins(s.total))}</small></span></a></li>`).join('')}</ul></div>` : ''}
    </div>
  </article>`;
}

/** One row of Organize: the names a recipe has, each with a way off, and a box to add one. */
function shelfOf(kind, title, mine, fixed, known, hint) {
  const has = [...fixed, ...mine].map((x) => x.toLowerCase());
  return `<div class="marks"><h3>${title}</h3>
    ${fixed.filter((t) => !mine.includes(t)).map((t) => `<span class="mark fixed" title="From the Recipes sheet">${esc(t)}</span>`).join('')}
    ${mine.map((t) => `<span class="mark">${esc(t)}<button type="button" data-drop-${kind}="${esc(t)}" aria-label="Take off ${esc(t)}">×</button></span>`).join('')}
    <form data-add="${kind}"><input name="name" maxlength="40" autocomplete="off" list="known-${kind}" placeholder="Add ${hint}" aria-label="Add to ${title.toLowerCase()}"><button>Add</button>
      <datalist id="known-${kind}">${known.filter((k) => !has.includes(k.toLowerCase())).map((k) => `<option value="${esc(k)}">`).join('')}</datalist></form>
  </div>`;
}

/**
 * Change how a recipe is organized. The page shows it at once and the database is told after;
 * if it will not take it, the change is put back and the page says so.
 */
let wrong = '';
async function organize(r, change) {
  const before = { star: r.star, groups: r.groups, labels: r.labels };
  Object.assign(r, change);
  wrong = '';
  draw();
  try {
    if ('groups' in change) await store.saveGroups(r.id, r.groups);
    else await store.saveMine(r.id, { star: r.star, labels: r.labels }, who);
  } catch {
    Object.assign(r, before);
    wrong = 'That didn’t save. Try again.';
    draw();
  }
}

/** Who the hash asks for, or on a wide screen the first of the list so the page is never empty. */
function showing() {
  const asked = data.recipes.find((r) => r.id === decodeURIComponent(location.hash.slice(1)));
  // On a wide screen the page stays on what was last open while the list is narrowed around it.
  const kept = data.recipes.find((r) => r.id === lastOpen);
  return { asked, r: asked ?? (wide.matches ? (kept ?? listed(data.recipes, f, sort)[0]?.recipes[0] ?? data.recipes[0]) : null) };
}

let lastOpen = '';
function draw(focus) {
  if (!data) return;
  if (!data.recipes.length) return say('The shelf is empty', 'Show Claude a photo of a recipe from one of our books and it will turn up here.');
  const { asked, r } = showing();
  if (r?.id !== lastOpen) wrong = '';
  lastOpen = r?.id ?? '';
  const scroll = app.querySelector('.list')?.scrollTop;
  app.className = asked ? 'reading' : '';
  app.innerHTML = `<header class="hero"><h1>What are we <em>cooking?</em></h1><p>${data.recipes.length} ${data.recipes.length === 1 ? 'recipe' : 'recipes'} from the cookbooks on our shelf.</p></header>
    <div class="shelf">${side(r?.id)}${page(r)}</div>
    <p class="foot">This shelf is filled from our Recipes sheet${data.synced ? `, last on ${esc(day(data.synced))}` : ''}. To add a recipe, show Claude a photo of the page. To leave a note or say you cooked one, tell Claude.</p>`;
  if (scroll) app.querySelector('.list').scrollTop = scroll;
  if (focus) {
    const el = document.getElementById(focus);
    el.focus();
    if (el.type === 'search') el.setSelectionRange(el.value.length, el.value.length);
  }
  if (r) fill(r);
}

/** Fetch what the open recipe still lacks, then draw again if it is still the one open. */
function fill(r) {
  const still = () => showing().r?.id === r.id;
  if (!full.has(r.id)) {
    full.set(r.id, undefined);
    store.recipe(r.id).then(
      (more) => full.set(r.id, more),
      () => full.set(r.id, null),
    ).then(() => still() && draw());
  }
  if (r.photo && !photos.has(r.id)) {
    store.photo(r.id).then((src) => {
      if (!src) return;
      photos.set(r.id, src);
      const img = document.getElementById('photo');
      if (still() && img) img.src = src;
    }, () => {});
  }
}

/** The small pictures arrive after the list, a hundred at a time, and are dropped into place. */
async function pictures() {
  const want = data.recipes.filter((r) => r.photo).map((r) => r.id);
  for (let i = 0; i < want.length; i += 100) {
    const got = await store.thumbs(want.slice(i, i + 100)).catch(() => ({}));
    for (const [id, src] of Object.entries(got)) {
      small.set(id, src);
      for (const el of app.querySelectorAll(`[data-thumb="${CSS.escape(id)}"]`)) {
        const img = Object.assign(document.createElement('img'), { className: 'thumb', src, alt: '' });
        el.replaceWith(img);
      }
    }
  }
}

let who = '';
async function open(name) {
  who = name ?? '';
  data = null;
  store.forget();
  if (!name) return say('Recipes', 'Sign in to open the shelf.');
  try {
    data = await store.shelf();
  } catch {
    return say('', 'The shelf didn’t open. Reload the page to try again.');
  }
  if (!data) return say('Recipes', 'This shelf is for our house, and this account isn’t on its list.');
  data.recipes ??= [];
  // If the marks cannot be read the shelf still opens, with nothing starred.
  withMarks(data.recipes, await store.marks().catch(() => ({})));
  draw();
  void pictures();
}

addEventListener('hashchange', () => {
  draw();
  if (!wide.matches) scrollTo(0, 0);
});
wide.addEventListener('change', () => draw());
app.addEventListener('input', (e) => {
  if (e.target.id === 'time') f.time = +e.target.value;
  else if (e.target.id === 'q') f.q = e.target.value;
  else if (e.target.id === 'sort') sort = e.target.value;
  else return;
  draw(e.target.id);
});
app.addEventListener('click', (e) => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  const r = data && showing().r;
  if ('toggleStar' in d) return void organize(r, { star: !r.star });
  if ('dropGroup' in d) return void organize(r, { groups: toggled(r.groups, d.dropGroup) });
  if ('dropLabel' in d) return void organize(r, { labels: toggled(r.labels, d.dropLabel) });
  if ('star' in d) f.star = !f.star;
  else if ('label' in d) f.label = f.label === d.label ? '' : d.label;
  else if ('course' in d) f.course = d.course;
  else if ('serves' in d) f.serves = +d.serves;
  else if ('main' in d) f.main = f.main === d.main ? '' : d.main;
  else if ('clear' in d) Object.assign(f, noFilters());
  else if ('fold' in d) localStorage.setItem('recipes.filters', (folded = !folded) ? 'folded' : 'open');
  else return;
  draw();
});
app.addEventListener('submit', (e) => {
  const kind = e.target.dataset.add;
  if (!kind) return;
  e.preventDefault();
  const r = showing().r;
  const name = named(e.target.elements.name.value, kind === 'label');
  if (!name) return;
  const key = kind === 'group' ? 'groups' : 'labels';
  // Already there, from us or from the sheet: nothing to do. Use the spelling a group already has.
  const known = (kind === 'group' ? groupsOf(data.recipes) : []).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name;
  if ([...r[key], ...(kind === 'label' ? (r.tags ?? []) : [])].some((x) => x.toLowerCase() === known.toLowerCase())) return draw();
  if (r[key].length >= 20) return;
  void organize(r, { [key]: [...r[key], known] });
});
onAccount((name) => void open(name));

