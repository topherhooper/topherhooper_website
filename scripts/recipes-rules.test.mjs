// Who can open the recipe shelf, and what they can change. Needs a Firestore emulator that has
// firestore.recipes.rules loaded; without RECIPES_EMULATOR_HOST the tests are skipped.
//
//   RECIPES_EMULATOR_HOST=127.0.0.1:8089 node --test scripts/recipes-rules.test.mjs
//
// It has its own variable, not FIRESTORE_EMULATOR_HOST, because rules.test.mjs wants an
// emulator loaded with the family tree's rules and one emulator holds one set.
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const host = process.env.RECIPES_EMULATOR_HOST;
const DOCS = `http://${host}/v1/projects/fluted-citizen-269819/databases/recipes/documents`;
const skip = !host && 'no emulator';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** What the emulator takes for a signed-in person: an unsigned token. */
const as = (email, email_verified = true) =>
  `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: email, user_id: email, aud: 'fluted-citizen-269819', iss: 'https://securetoken.google.com/fluted-citizen-269819', iat: 1, exp: 9999999999, email, email_verified })}.`;
const call = async (who, method, path, fields) => {
  const res = await fetch(`${DOCS}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(who && { authorization: `Bearer ${who}` }) },
    body: fields && JSON.stringify({ fields }),
  });
  await res.arrayBuffer();
  return res.status;
};
const list = (...names) => ({ arrayValue: { values: names.map((stringValue) => ({ stringValue })) } });
const ADMIN = 'owner'; // the emulator's word for "skip the rules"

const cook = as('Cook@Example.com'); // the list holds lower case; Google may not
const other = as('other@example.com');
const stranger = as('stranger@example.com');
const shelfOf = (email) => `/shelves/${encodeURIComponent(email)}`;
const MINE = shelfOf('cook@example.com');
const THEIRS = shelfOf('other@example.com');
const HOLDS = ['/shelf/index', '/recipe/R001', '/photo/R001', '/thumb/R001'];

before(async () => {
  if (skip) return;
  const json = { json: { stringValue: '{}' } };
  const jpeg = { jpeg: { bytesValue: 'AAAA' } };
  for (const [path, fields] of [
    ...[MINE, THEIRS, shelfOf('stranger@example.com')].flatMap((s) => [[`${s}/shelf/index`, json], [`${s}/recipe/R001`, json], [`${s}/photo/R001`, jpeg], [`${s}/thumb/R001`, jpeg]]),
    ['/shelf/info', { synced: { stringValue: 'now' } }],
    ['/sync/state', json],
    ['/access/people', { emails: list('cook@example.com', 'other@example.com') }],
  ])
    assert.equal(await call(ADMIN, 'PATCH', path, fields), 200);
});

test('someone on the list can read their own shelf', { skip }, async () => {
  for (const doc of HOLDS) assert.equal(await call(cook, 'GET', MINE + doc), 200, doc);
  for (const doc of HOLDS) assert.equal(await call(other, 'GET', THEIRS + doc), 200, doc);
  for (const who of [cook, other]) assert.equal(await call(who, 'GET', '/shelf/info'), 200);
});
test('nobody can read another person’s shelf', { skip }, async () => {
  for (const doc of [...HOLDS, '/mark/R001', '/mark', '/recipe', '']) {
    assert.equal(await call(cook, 'GET', THEIRS + doc), 403, doc);
    assert.equal(await call(other, 'GET', MINE + doc), 403, doc);
  }
});
test('nobody off the list can read anything, even a shelf kept under their own email', { skip }, async () => {
  for (const who of [null, stranger, as('cook@example.com', false)])
    for (const doc of [...HOLDS.map((d) => MINE + d), ...HOLDS.map((d) => shelfOf('stranger@example.com') + d), MINE + '/mark/R001', MINE + '/mark', '/shelf/info', '/access/people', '/sync/state', '/shelves'])
      assert.equal(await call(who, 'GET', doc), 403, doc);
});
test('the page cannot change a recipe, the list of people or the sync’s notes', { skip }, async () => {
  for (const who of [null, stranger, cook]) {
    for (const doc of [...HOLDS.map((d) => MINE + d), MINE + '/recipe/R999', '/shelf/info', '/access/people', '/sync/state', '/other/thing'])
      assert.equal(await call(who, 'PATCH', doc, { json: { stringValue: 'x' } }), 403, doc);
    assert.equal(await call(who, 'DELETE', MINE + '/recipe/R001'), 403);
  }
  for (const doc of ['/access/people', '/sync/state', MINE + '/recipe', MINE + '/photo', '/shelves']) assert.equal(await call(cook, 'GET', doc), 403, doc);
});
test('how a shelf is organized is its owner’s to set and to see', { skip }, async () => {
  const mark = { star: { booleanValue: true }, groups: list('Taco night'), labels: list('spicy') };
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R001`, mark), 200);
  assert.equal(await call(cook, 'GET', `${MINE}/mark/R001`), 200);
  assert.equal(await call(cook, 'GET', `${MINE}/mark`), 200);
  // One part at a time, as the page sends it.
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R003?updateMask.fieldPaths=star`, { star: { booleanValue: true } }), 200);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R003?updateMask.fieldPaths=groups`, { groups: list('Sides') }), 200);
  for (const who of [other, stranger, null]) {
    assert.equal(await call(who, 'GET', `${MINE}/mark/R001`), 403);
    assert.equal(await call(who, 'GET', `${MINE}/mark`), 403);
    assert.equal(await call(who, 'PATCH', `${MINE}/mark/R001`, mark), 403);
  }
});
test('a mark holds a star, groups and labels, and nothing else', { skip }, async () => {
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R002`, { star: { stringValue: 'yes' } }), 403);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R002`, { groups: { stringValue: 'all' } }), 403);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R002`, { labels: list(), admin: { booleanValue: true } }), 403);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R002`, { groups: list(...Array.from({ length: 21 }, (_, i) => `g${i}`)) }), 403);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/${'x'.repeat(41)}`, { groups: list() }), 403);
  assert.equal(await call(cook, 'DELETE', `${MINE}/mark/R001`), 403);
});
test('taking someone off the list shuts them out of their own shelf', { skip }, async () => {
  assert.equal(await call(ADMIN, 'PATCH', '/access/people', { emails: list('other@example.com') }), 200);
  assert.equal(await call(cook, 'GET', `${MINE}/shelf/index`), 403);
  assert.equal(await call(cook, 'PATCH', `${MINE}/mark/R001`, { groups: list() }), 403);
  assert.equal(await call(other, 'GET', `${THEIRS}/shelf/index`), 200);
});
