// The recipe shelf: what the page works out from its data, and what the sync makes of the sheet.
//   node --test scripts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANY_TIME, LOOSE, choices, cookLink, filtersOn, ingredients, listed, mins, named, noFilters, pass, steps, toggled, withMarks } from '../site/recipes/shelf.js';
import { letters, marksForSheet, ownerOf, photoIdOf, plan, shelfFrom, shelvesFrom } from './recipes-sync.mjs';

const HEAD = ['ID', 'Title', 'Book', 'Page', 'Serves', 'Hands-on min', 'Total min', 'Tags', 'Main ingredients', 'Ingredients', 'Steps', 'Notes', 'Last cooked', 'Added', 'Checked', 'Course', 'Groups', 'Starred', 'Labels', 'Added by'];
const row = (id, title, book, serves, total, tags, main, course, added = '', cooked = '') => [id, title, book, '10', serves, '10', total, tags, main, '1 | cup | flour |', '1. Mix.', '', cooked, added, '', course];
const ROWS = [
  HEAD,
  row('R001', 'Tacos', 'Weeknights', '4', '30', 'Dinner, fast', 'Steak, Tortillas', 'full meal', '2026-12-01', '2026-12-20'),
  row('R002', 'Pasta', 'Weeknights', '4 to 6', '45 minutes', 'dinner', 'pasta, tomatoes', 'Mains', '2026-12-05'),
  row('R003', 'Greens', 'Sides', '2', '10', '', 'kale', 'side', '2026-12-03', '2026-11-01'),
  row('R004', 'Loaf', 'Baking', '10', '', 'weekend', 'flour', 'Baking', '2026-11-20'),
];
const BOOKS = [['Book', 'Full title', 'Author', 'Notes'], ['Weeknights', 'Weeknights at Home', 'A. Cook', '']];
const shelf = () => shelfFrom(ROWS, BOOKS);
const recipes = (marks = {}) => withMarks(shelf().index.recipes, marks);
const ids = (list) => list.map((r) => r.id);
const f = (change) => ({ ...noFilters(), ...change });

test('the sheet becomes the list and the details', () => {
  const { index, details, skipped } = shelf();
  assert.equal(skipped, 0);
  assert.deepEqual(ids(index.recipes), ['R001', 'R002', 'R003', 'R004']);
  assert.deepEqual(index.recipes[0], { id: 'R001', title: 'Tacos', book: 'Weeknights', page: '10', serves: 4, hands: 10, total: 30, course: 'Full meal', tags: ['dinner', 'fast'], main: ['steak', 'tortillas'], cooked: '2026-12-20', added: '2026-12-01', checked: false, photo: '' });
  assert.equal(index.recipes[1].serves, 4); // "4 to 6" feeds at least 4
  assert.equal(index.recipes[1].total, 45);
  assert.equal(index.recipes[1].course, 'Main');
  assert.equal(index.recipes[3].total, 0);
  assert.deepEqual(index.books, { Weeknights: { title: 'Weeknights at Home', author: 'A. Cook' } });
  assert.deepEqual(details.R001, { ingredients: '1 | cup | flour |', steps: '1. Mix.', notes: '' });
  // The list is what every visit downloads: the long text stays out of it.
  assert.ok(!JSON.stringify(index).includes('flour |'));
});
test('rows that cannot be used are skipped, and empty rows are not counted', () => {
  const { index, skipped } = shelfFrom([HEAD, ['', ''], ['R 1/x', 'Bad id'], ['R009', ''], ['R010', 'Fine'], ['R010', 'Same id again']], []);
  assert.deepEqual(ids(index.recipes), ['R010']);
  assert.equal(index.recipes[0].title, 'Fine');
  assert.equal(skipped, 3);
});
test('the sheet may put its columns in any order', () => {
  const { index } = shelfFrom([['Title', 'Course', 'ID'], ['Soup', 'main', 'R1']], []);
  assert.deepEqual([index.recipes[0].id, index.recipes[0].title, index.recipes[0].course], ['R1', 'Soup', 'Main']);
});

test('a photo is matched to a recipe by the start of its name', () => {
  const all = ['R1', 'R12', 'R120'];
  assert.equal(photoIdOf('R12.jpg', all), 'R12');
  assert.equal(photoIdOf('r120 tacos.PNG', all), 'R120');
  assert.equal(photoIdOf('R1-plate.jpeg', all), 'R1');
  assert.equal(photoIdOf('R13.jpg', all), null);
  assert.equal(photoIdOf('IMG_2041.jpg', all), null);
});

test('only what changed is sent', () => {
  const first = plan(shelf(), { R001: 'aaa' });
  assert.equal(first.index, true);
  assert.deepEqual(first.recipes, ['R001', 'R002', 'R003', 'R004']);
  assert.deepEqual(first.photos, ['R001']);
  const again = plan(shelf(), { R001: 'aaa' }, first.next);
  assert.deepEqual([again.index, again.recipes, again.photos, again.goneRecipes, again.gonePhotos], [false, [], [], [], []]);

  const changed = [...ROWS];
  changed[2] = [...changed[2]];
  changed[2][10] = '1. Boil.'; // a step: the details change, the list does not
  const edit = plan(shelfFrom(changed, BOOKS), { R001: 'aaa' }, first.next);
  assert.deepEqual([edit.index, edit.recipes], [false, ['R002']]);

  const fewer = plan(shelfFrom(ROWS.slice(0, 4), BOOKS), { R003: 'bbb' }, first.next);
  assert.equal(fewer.index, true);
  assert.deepEqual([fewer.goneRecipes, fewer.gonePhotos, fewer.photos], [['R004'], ['R001'], ['R003']]);
});

test('each row goes to the shelf of the person who added it, and to nobody else’s', () => {
  const by = (who) => (r, i) => (i ? [...r, '', '', '', who(i)] : r);
  const rows = ROWS.map(by((i) => ['Sam@Example.com ', 'alex@example.com', 'sam@example.com', ''][i - 1]));
  const { shelves, skipped, unowned } = shelvesFrom(rows, [...BOOKS, ['Sides', 'Sides, Mostly', 'B. Cook', '']]);
  assert.deepEqual(Object.keys(shelves).sort(), ['alex@example.com', 'sam@example.com']);
  assert.deepEqual(ids(shelves['sam@example.com'].index.recipes), ['R001', 'R003']);
  assert.deepEqual(ids(shelves['alex@example.com'].index.recipes), ['R002']);
  assert.deepEqual(Object.keys(shelves['alex@example.com'].details), ['R002']);
  // A shelf lists only the books its own recipes are from.
  assert.deepEqual(Object.keys(shelves['sam@example.com'].index.books), ['Weeknights', 'Sides']);
  assert.deepEqual(Object.keys(shelves['alex@example.com'].index.books), ['Weeknights']);
  // A row that names no one is on no shelf.
  assert.deepEqual([skipped, unowned], [0, 1]);
  assert.ok(!JSON.stringify(shelves).includes('Loaf'));
  assert.ok(!JSON.stringify(Object.values(shelves)).includes('example.com')); // an email is where a shelf is kept, never in it
  assert.deepEqual(['a@b.co', ' A@B.Co ', 'Sam', '', 'a@b', 'a b@c.d', 'a/b@c.d'].map(ownerOf), ['a@b.co', 'a@b.co', '', '', '', '', '']);
  // With no "Added by" column at all, nothing is on a shelf.
  assert.deepEqual(shelvesFrom(ROWS, BOOKS).shelves, {});
});
test('a recipe that changes hands leaves one shelf and joins the other', () => {
  const rows = (who) => ROWS.map((r, i) => (i ? [...r, '', '', '', i === 1 ? who : 'sam@example.com'] : r));
  const before = shelvesFrom(rows('sam@example.com'), BOOKS).shelves;
  const state = plan(before['sam@example.com'], {}).next;
  const after = shelvesFrom(rows('alex@example.com'), BOOKS).shelves;
  assert.deepEqual(plan(after['sam@example.com'], {}, state).goneRecipes, ['R001']);
  assert.deepEqual(plan(after['alex@example.com'], {}, undefined).recipes, ['R001']);
});

test('stars, groups and labels go back to their own columns of the sheet', () => {
  const marks = { R001: { star: true, groups: ['Taco night'], labels: ['spicy'] }, R002: { star: false, groups: [], labels: ['quick', 'kids'] }, R003: { groups: ['Taco night', 'Sides we like'] } };
  const back = marksForSheet(ROWS, marks);
  assert.deepEqual(back.Groups, { col: 16, values: ['Taco night', '', 'Taco night, Sides we like', ''] });
  assert.deepEqual(back.Starred, { col: 17, values: ['yes', '', '', ''] });
  assert.deepEqual(back.Labels, { col: 18, values: ['spicy', 'quick, kids', '', ''] });
  // Once the sheet says so, there is nothing to write.
  const said = ROWS.map((r, i) => (i ? [...r, ...Array(16 - r.length).fill(''), back.Groups.values[i - 1], back.Starred.values[i - 1], back.Labels.values[i - 1]] : r));
  assert.equal(marksForSheet(said, marks), null);
  // A sheet without those columns is left alone.
  assert.equal(marksForSheet([HEAD.slice(0, 16), ...ROWS.slice(1)], marks), null);
  assert.deepEqual([letters(0), letters(16), letters(25), letters(26), letters(27)], ['A', 'Q', 'Z', 'AA', 'AB']);
});

test('filters narrow the list and combine', () => {
  const all = recipes({ R003: { star: true, labels: ['easy'] } });
  assert.deepEqual(ids(pass(all, f({}))), ['R001', 'R002', 'R003', 'R004']);
  assert.deepEqual(ids(pass(all, f({ course: 'Main' }))), ['R002']);
  assert.deepEqual(ids(pass(all, f({ time: 1 }))), ['R001', 'R003']); // 30 minutes or less; no time written is not quick
  assert.deepEqual(ids(pass(all, f({ time: ANY_TIME }))).length, 4);
  assert.deepEqual(ids(pass(all, f({ serves: 4 }))), ['R001', 'R002', 'R004']);
  assert.deepEqual(ids(pass(all, f({ main: 'kale' }))), ['R003']);
  assert.deepEqual(ids(pass(all, f({ star: true }))), ['R003']);
  assert.deepEqual(ids(pass(all, f({ label: 'dinner' }))), ['R001', 'R002']); // a tag from the sheet
  assert.deepEqual(ids(pass(all, f({ label: 'easy' }))), ['R003']); // a label of our own
  assert.deepEqual(ids(pass(all, f({ q: 'weeknights TOM' }))), ['R002']);
  assert.deepEqual(ids(pass(all, f({ serves: 4, time: 1 }))), ['R001']);
  assert.equal(filtersOn(f({ serves: 4, time: 1, q: 'x' })), 2);
});
test('each choice says how many it would leave, given the others', () => {
  const offer = choices(recipes({ R001: { star: true } }), f({ serves: 4 }));
  assert.equal(offer.all, 3);
  assert.equal(offer.starred, 1);
  assert.deepEqual(offer.courses, [{ name: 'Full meal', n: 1 }, { name: 'Main', n: 1 }, { name: 'Side', n: 0 }, { name: 'Baking', n: 1 }]);
  assert.deepEqual(offer.labels.map((l) => [l.name, l.n]), [['dinner', 2], ['fast', 1], ['weekend', 1]]);
  assert.ok(!offer.mains.some((m) => m.name === 'kale')); // would leave nothing, so it is not offered
});
test('the list by book, by group, and newest first', () => {
  const all = () => recipes({ R001: { groups: ['Taco night'] }, R003: { groups: ['Taco night', 'Easy'] } });
  assert.deepEqual(listed(all(), f({}), 'book').map((run) => [run.heading, ids(run.recipes)]), [['Weeknights', ['R002', 'R001']], ['Sides', ['R003']], ['Baking', ['R004']]]);
  assert.deepEqual(listed(all(), f({}), 'group').map((run) => [run.heading, ids(run.recipes)]), [['Easy', ['R003']], ['Taco night', ['R003', 'R001']], [LOOSE, ['R004', 'R002']]]);
  assert.deepEqual(ids(listed(all(), f({}), 'added')[0].recipes), ['R002', 'R003', 'R001', 'R004']);
  assert.deepEqual(ids(listed(all(), f({}), 'quick')[0].recipes), ['R003', 'R001', 'R002', 'R004']); // no time comes last
  assert.deepEqual(ids(listed(all(), f({}), 'fresh')[0].recipes).slice(0, 2), ['R001', 'R003']);
  assert.deepEqual(listed(all(), f({ q: 'nothing like this' }), 'added'), []);
});

test('ingredients and steps read as the sheet writes them', () => {
  assert.deepEqual(ingredients('Sauce:\n1 1/2 | lb | chicken thighs | bone in\n2 | | lemons | juiced\nsalt to taste\n\n1 | tsp | salt'), [
    { group: 'Sauce' },
    { amount: '1 1/2 lb', item: 'chicken thighs', note: 'bone in' },
    { amount: '2', item: 'lemons', note: 'juiced' },
    { amount: '', item: 'salt to taste', note: '' },
    { amount: '1 tsp', item: 'salt', note: '' },
  ]);
  assert.deepEqual(steps('1. Heat the oven to 425.\n2) Roast 40 minutes.\n\nRest.'), ['Heat the oven to 425.', 'Roast 40 minutes.', 'Rest.']);
  assert.deepEqual([mins(25), mins(60), mins(90), mins(0)], ['25 min', '1 hr', '1 hr 30', '']);
});
test('names and the link to Claude', () => {
  assert.equal(named('  Taco   night '), 'Taco night');
  assert.equal(named(' Kid Favorite ', true), 'kid favorite');
  assert.equal(named('x'.repeat(60)).length, 40);
  assert.deepEqual(toggled(['a', 'B'], 'b'), ['a']);
  assert.deepEqual(toggled(['a'], 'c'), ['a', 'c']);
  const link = new URL(cookLink({ id: 'R001', title: 'Tacos & beans' }));
  assert.equal(link.origin + link.pathname, 'https://claude.ai/new');
  assert.equal(link.searchParams.get('q'), "Let's cook Tacos & beans (R001) from our Recipes sheet. Show me the recipe card.");
});
