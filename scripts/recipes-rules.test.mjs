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

// In these tests a person's uid is their email, as `as` makes it.
const cook = as('Cook@Example.com'); // the list holds lower case; Google may not
const other = as('other@example.com');
const stranger = as('stranger@example.com');
const mine = (who) => `/person/${encodeURIComponent(who)}`;
const READS = ['/shelf/index', '/recipe/R001', '/photo/R001', '/thumb/R001'];

before(async () => {
  if (skip) return;
  for (const [path, fields] of [
    ['/shelf/index', { json: { stringValue: '{}' } }],
    ['/recipe/R001', { json: { stringValue: '{}' } }],
    ['/photo/R001', { jpeg: { bytesValue: 'AAAA' } }],
    ['/thumb/R001', { jpeg: { bytesValue: 'AAAA' } }],
    ['/sync/state', { json: { stringValue: '{}' } }],
    ['/access/people', { emails: list('cook@example.com', 'other@example.com') }],
  ])
    assert.equal(await call(ADMIN, 'PATCH', path, fields), 200);
});

test('people on the list can read the shelf', { skip }, async () => {
  for (const who of [cook, other]) for (const doc of READS) assert.equal(await call(who, 'GET', doc), 200, doc);
});
test('nobody else can read anything', { skip }, async () => {
  for (const who of [null, stranger, as('cook@example.com', false)])
    for (const doc of [...READS, '/mark/R001', '/mark', '/access/people', '/sync/state', '/shelf', '/recipe', mine('cook@example.com') + '/mark/R001'])
      assert.equal(await call(who, 'GET', doc), 403, doc);
});
test('the page cannot change a recipe, the list of people or the sync’s notes', { skip }, async () => {
  for (const who of [null, stranger, cook]) {
    for (const doc of [...READS, '/recipe/R999', '/access/people', '/sync/state', '/other/thing'])
      assert.equal(await call(who, 'PATCH', doc, { json: { stringValue: 'x' } }), 403, doc);
    assert.equal(await call(who, 'DELETE', '/recipe/R001'), 403);
  }
  for (const doc of ['/access/people', '/sync/state', '/recipe', '/photo']) assert.equal(await call(cook, 'GET', doc), 403, doc);
});
test('groups are shared by everyone on the list', { skip }, async () => {
  assert.equal(await call(cook, 'PATCH', '/mark/R001', { groups: list('Taco night') }), 200);
  assert.equal(await call(other, 'GET', '/mark/R001'), 200);
  assert.equal(await call(other, 'GET', '/mark'), 200);
  assert.equal(await call(other, 'PATCH', '/mark/R001', { groups: list() }), 200);
  assert.equal(await call(stranger, 'PATCH', '/mark/R001', { groups: list('x') }), 403);
  assert.equal(await call(null, 'PATCH', '/mark/R001', { groups: list('x') }), 403);
});
test('a group document holds groups and nothing else', { skip }, async () => {
  assert.equal(await call(cook, 'PATCH', '/mark/R002', { groups: { stringValue: 'all' } }), 403);
  assert.equal(await call(cook, 'PATCH', '/mark/R002', { groups: list(), star: { booleanValue: true } }), 403);
  assert.equal(await call(cook, 'PATCH', '/mark/R002', { groups: list(...Array.from({ length: 21 }, (_, i) => `g${i}`)) }), 403);
  assert.equal(await call(cook, 'PATCH', `/mark/${'x'.repeat(41)}`, { groups: list() }), 403);
  assert.equal(await call(cook, 'DELETE', '/mark/R001'), 403);
});
test('stars and labels are each person’s own', { skip }, async () => {
  const star = { star: { booleanValue: true }, labels: list('spicy') };
  const me = mine('Cook@Example.com');
  assert.equal(await call(cook, 'PATCH', `${me}/mark/R001`, star), 200);
  assert.equal(await call(cook, 'GET', `${me}/mark/R001`), 200);
  assert.equal(await call(cook, 'GET', `${me}/mark`), 200);
  assert.equal(await call(cook, 'PATCH', me, { name: { stringValue: 'Cook' } }), 200);
  for (const who of [other, stranger, null]) {
    assert.equal(await call(who, 'GET', `${me}/mark/R001`), 403);
    assert.equal(await call(who, 'GET', `${me}/mark`), 403);
    assert.equal(await call(who, 'PATCH', `${me}/mark/R001`, star), 403);
    assert.equal(await call(who, 'PATCH', me, { name: { stringValue: 'Not me' } }), 403);
  }
  assert.equal(await call(cook, 'PATCH', `${me}/mark/R002`, { star: { stringValue: 'yes' }, labels: list() }), 403);
  assert.equal(await call(cook, 'PATCH', `${me}/mark/R002`, { ...star, groups: list('x') }), 403);
  assert.equal(await call(cook, 'PATCH', me, { name: { stringValue: 'x'.repeat(81) } }), 403);
  assert.equal(await call(cook, 'PATCH', me, { name: { stringValue: 'Cook' }, admin: { booleanValue: true } }), 403);
});
test('taking someone off the list shuts them out', { skip }, async () => {
  assert.equal(await call(ADMIN, 'PATCH', '/access/people', { emails: list('other@example.com') }), 200);
  assert.equal(await call(cook, 'GET', '/shelf/index'), 403);
  assert.equal(await call(cook, 'PATCH', '/mark/R001', { groups: list() }), 403);
  assert.equal(await call(other, 'GET', '/shelf/index'), 200);
});
