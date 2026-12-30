// What the recipe shelf works out from its data: which recipes fit the filters, how many each
// choice would leave, and how a recipe's ingredients and steps read. No page and no network
// here, so `node --test scripts` can check it.

/** The stops of the "ready in" slider, in minutes. 0 is any time. */
export const TIMES = [15, 30, 45, 60, 90, 0];
export const ANY_TIME = TIMES.length - 1;
/** The "feeds at least" choices. 0 is any number. */
export const FEEDS = [0, 2, 4, 6, 8];
/** The order courses are offered in. One the sheet uses that is not here comes after these. */
export const COURSES = ['Full meal', 'Main', 'Side', 'Breakfast', 'Baking', 'Dessert'];
/** The ways to lay out the list. The first two put it under headings; the rest are one run. */
export const SORTS = { book: 'By book', group: 'By group', added: 'Newest first', quick: 'Quickest first', stale: 'Not cooked lately', fresh: 'Cooked lately' };

export const noFilters = () => ({ star: false, course: '', time: ANY_TIME, serves: 0, main: '', label: '', q: '' });

/**
 * How a recipe has been organized on the page: the groups it is in, which everyone on the shelf
 * shares, and the star and labels of the person signed in, which are theirs alone. `marks` is
 * { id: { star, groups, labels } }; a recipe nobody has touched has no entry.
 */
export function withMarks(recipes, marks) {
  for (const r of recipes) {
    const m = marks[r.id] ?? {};
    r.star = m.star === true;
    r.groups = m.groups ?? [];
    r.labels = m.labels ?? [];
  }
  return recipes;
}
/** A recipe's labels: the tags the sheet gives it, then the ones people added on the page. */
export const labelsOf = (r) => [...new Set([...(r.tags ?? []), ...(r.labels ?? [])])];

/** A group or label name as it is kept: trimmed, single-spaced, at most 40 characters. Labels are lower case. */
export function named(text, lower = false) {
  const name = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
  return lower ? name.toLowerCase() : name;
}
/** `list` with `name` added, or taken out if it was there. Names differing only in case are the same. */
export function toggled(list, name) {
  const same = (x) => x.toLowerCase() === name.toLowerCase();
  return list.some(same) ? list.filter((x) => !same(x)) : [...list, name];
}
/** Every group, or every label, in use on the shelf, in alphabetical order. */
export const groupsOf = (recipes) => [...new Set(recipes.flatMap((r) => r.groups ?? []))].sort((a, b) => a.localeCompare(b));
export const allLabels = (recipes) => [...new Set(recipes.flatMap(labelsOf))].sort((a, b) => a.localeCompare(b));

/** "1 hr 30" for 90, "25 min" for 25, and nothing for a time the sheet does not give. */
export function mins(m) {
  if (!m) return '';
  return m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ' ' + (m % 60) : ''}` : `${m} min`;
}

const words = (r) => [r.title, r.book, r.course, ...(r.main ?? []), ...labelsOf(r), ...(r.groups ?? [])].join(' ').toLowerCase();

/** The recipes that pass every filter, or every filter but the one named in `skip`. */
export function pass(recipes, f, skip) {
  const q = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const max = TIMES[f.time];
  return recipes.filter(
    (r) =>
      (skip === 'star' || !f.star || r.star) &&
      (skip === 'label' || !f.label || labelsOf(r).includes(f.label)) &&
      (skip === 'course' || !f.course || r.course === f.course) &&
      // A recipe with no time written down is not known to be quick, so a time limit leaves it out.
      (skip === 'time' || !max || (r.total > 0 && r.total <= max)) &&
      (skip === 'serves' || !f.serves || r.serves >= f.serves) &&
      (skip === 'main' || !f.main || (r.main ?? []).includes(f.main)) &&
      (!q.length || q.every((w) => words(r).includes(w))),
  );
}

/** How many of the filters are on. Search is not counted: it is always in view. */
export const filtersOn = (f) => (f.star ? 1 : 0) + (f.course ? 1 : 0) + (TIMES[f.time] ? 1 : 0) + (f.serves ? 1 : 0) + (f.main ? 1 : 0) + (f.label ? 1 : 0);

/**
 * What each filter offers, with how many recipes each choice would leave given the other
 * filters. A choice that would leave none is still listed, with 0, so the page can grey it out.
 */
export function choices(recipes, f) {
  const count = (skip, test) => pass(recipes, f, skip).filter(test).length;
  const used = [...new Set(recipes.map((r) => r.course).filter(Boolean))];
  const courses = [...COURSES.filter((c) => used.includes(c)), ...used.filter((c) => !COURSES.includes(c)).sort()];
  const mains = [...new Set(recipes.flatMap((r) => r.main ?? []))]
    .map((name) => ({ name, n: count('main', (r) => r.main.includes(name)) }))
    .filter((m) => m.n || m.name === f.main)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, 16);
  const labels = allLabels(recipes)
    .map((name) => ({ name, n: count('label', (r) => labelsOf(r).includes(name)) }))
    .filter((l) => l.n || l.name === f.label)
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, 24);
  return {
    all: pass(recipes, f, 'course').length,
    starred: count('star', (r) => r.star),
    labels,
    courses: courses.map((name) => ({ name, n: count('course', (r) => r.course === name) })),
    mains,
  };
}

const last = (a, b) => (a.cooked || '').localeCompare(b.cooked || '');
const SORTERS = {
  quick: (a, b) => (a.total || 1e9) - (b.total || 1e9),
  stale: last,
  fresh: (a, b) => last(b, a),
  added: (a, b) => (b.added || '').localeCompare(a.added || ''),
};

/** What a recipe that is in no group is listed under, in "By group". */
export const LOOSE = 'Not in a group';

/**
 * The list as the page shows it: runs of recipes, each { heading, kind, recipes }. "By book" is
 * one run per book, in the order the books first appear. "By group" is one per group, in
 * alphabetical order, with a recipe under every group it is in and the rest last. Any other
 * sort is a single run with no heading.
 */
export function listed(recipes, f, sort) {
  const found = pass(recipes, f);
  const byTitle = (a, b) => a.title.localeCompare(b.title);
  if (SORTERS[sort]) return found.length ? [{ heading: '', kind: '', recipes: found.sort(SORTERS[sort]) }] : [];
  const runs = new Map();
  const put = (heading, r) => runs.set(heading, [...(runs.get(heading) ?? []), r]);
  if (sort === 'group') {
    for (const g of groupsOf(found)) runs.set(g, []);
    for (const r of found) for (const g of r.groups ?? []) put(g, r);
    const loose = found.filter((r) => !(r.groups ?? []).length);
    const out = [...runs].map(([heading, list]) => ({ heading, kind: 'group', recipes: list.sort(byTitle) }));
    return loose.length ? [...out, { heading: LOOSE, kind: 'loose', recipes: loose.sort(byTitle) }] : out;
  }
  for (const r of found) put(r.book, r);
  return [...runs].map(([heading, list]) => ({ heading, kind: 'book', recipes: list.sort(byTitle) }));
}

/**
 * The sheet writes an ingredient as "amount | unit | item | note" and a group of them as a line
 * ending in a colon. A line that is neither is kept whole, as the item.
 */
export function ingredients(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      if (!line.includes('|')) return line.endsWith(':') ? { group: line.slice(0, -1) } : { amount: '', item: line, note: '' };
      const [amount = '', unit = '', item = '', ...note] = line.split('|').map((s) => s.trim());
      return { amount: [amount, unit].filter(Boolean).join(' '), item, note: note.join(', ') };
    });
}

/** One step per line. The sheet numbers them; the page numbers them itself. */
export function steps(text) {
  return String(text ?? '')
    .split('\n')
    .map((line) => line.trim().replace(/^\d+\s*[.)]\s*/, ''))
    .filter(Boolean);
}

/** The link that opens a new Claude chat with the ask for this recipe filled in. */
export function cookLink(r) {
  const ask = `Let's cook ${r.title} (${r.id}) from our Recipes sheet. Show me the recipe card.`;
  return 'https://claude.ai/new?q=' + encodeURIComponent(ask);
}

/** A colour for a book, steady from visit to visit: the same name always gets the same one. */
const INKS = ['#b4471a', '#5e367c', '#3b5e27', '#11606b', '#b02e66', '#8a6a0f', '#3f5f9c'];
export function inkOf(book) {
  let n = 0;
  for (const ch of String(book)) n = (n * 31 + ch.codePointAt(0)) >>> 0;
  return INKS[n % INKS.length];
}
