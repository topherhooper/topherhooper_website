// Who can open the full family tree. Needs a Firestore emulator that has firestore.rules loaded
// for the "family" database; without FIRESTORE_EMULATOR_HOST the tests are skipped.
//
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8088 node --test scripts
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const host = process.env.FIRESTORE_EMULATOR_HOST;
const DOCS = `http://${host}/v1/projects/fluted-citizen-269819/databases/family/documents`;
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
const list = (...emails) => ({ emails: { arrayValue: { values: emails.map((e) => ({ stringValue: e })) } } });
const ADMIN = 'owner'; // the emulator's word for "skip the rules"

const owner = as('owner@example.com');
const cousin = as('Cousin@Example.com'); // the list holds lower case; Google may not
const stranger = as('stranger@example.com');
const guest = as('Guest@Example.com');
const CODE = 'a-long-code-nobody-could-guess';
const code = (c) => ({ code: { stringValue: c } });
/** Join by the invite link: make joined/<email>, as the page does. */
const join = (who, email, c) => call(who, 'POST', `/joined?documentId=${encodeURIComponent(email)}`, code(c));

before(async () => {
  if (skip) return;
  for (const [path, fields] of [
    ['/tree/info', { updated: { stringValue: 'today' } }],
    ['/tree/data', { json: { stringValue: '{}' } }],
    ['/access/owner', { email: { stringValue: 'owner@example.com' } }],
    ['/access/people', list('cousin@example.com')],
  ])
    assert.equal(await call(ADMIN, 'PATCH', path, fields), 200);
});

test('the owner and people on the list can open the tree', { skip }, async () => {
  for (const who of [owner, cousin]) for (const doc of ['/tree/info', '/tree/data']) assert.equal(await call(who, 'GET', doc), 200);
});
test('nobody else can', { skip }, async () => {
  for (const who of [null, stranger, as('cousin@example.com', false), as('owner@example.com', false)])
    for (const doc of ['/tree/info', '/tree/data', '/tree', '/access/people', '/access/owner', '/access'])
      assert.equal(await call(who, 'GET', doc), 403, doc);
});
test('nobody can change the tree or the owner from the page', { skip }, async () => {
  for (const who of [null, stranger, cousin, owner]) {
    for (const doc of ['/tree/data', '/tree/more', '/access/owner', '/access/other'])
      assert.equal(await call(who, 'PATCH', doc, { email: { stringValue: 'x@example.com' } }), 403, doc);
    assert.equal(await call(who, 'DELETE', '/tree/data'), 403);
    assert.equal(await call(who, 'DELETE', '/access/people'), 403);
  }
});
test('only the owner sees and edits the list', { skip }, async () => {
  for (const who of [null, stranger, cousin]) {
    assert.equal(await call(who, 'GET', '/access/people'), 403);
    assert.equal(await call(who, 'PATCH', '/access/people', list('stranger@example.com')), 403);
  }
  assert.equal(await call(owner, 'GET', '/access/people'), 200);
  assert.equal(await call(owner, 'PATCH', '/access/people', { emails: { stringValue: 'everyone' } }), 403);
  assert.equal(await call(owner, 'PATCH', '/access/people', { ...list(), other: { stringValue: 'x' } }), 403);
});
test('adding someone lets them in, and removing them shuts them out', { skip }, async () => {
  assert.equal(await call(owner, 'PATCH', '/access/people', list('stranger@example.com')), 200);
  assert.equal(await call(stranger, 'GET', '/tree/data'), 200);
  assert.equal(await call(cousin, 'GET', '/tree/data'), 403);
  assert.equal(await call(owner, 'PATCH', '/access/people', list()), 200);
  assert.equal(await call(stranger, 'GET', '/tree/data'), 403);
  assert.equal(await call(owner, 'PATCH', '/access/people', list('cousin@example.com')), 200);
});

test('only the owner makes, sees and ends the invite link', { skip }, async () => {
  for (const who of [null, stranger, cousin]) {
    assert.equal(await call(who, 'PATCH', '/access/invite', code(CODE)), 403);
    assert.equal(await call(who, 'GET', '/access/invite'), 403);
    assert.equal(await call(who, 'DELETE', '/access/invite'), 403);
  }
  assert.equal(await call(owner, 'PATCH', '/access/invite', code('short')), 403);
  assert.equal(await call(owner, 'PATCH', '/access/invite', { ...code(CODE), other: { stringValue: 'x' } }), 403);
  assert.equal(await call(owner, 'PATCH', '/access/invite', code(CODE)), 200);
  assert.equal(await call(owner, 'GET', '/access/invite'), 200);
});
test('the invite link lets in whoever has it, under their own email only', { skip }, async () => {
  assert.equal(await call(guest, 'GET', '/tree/data'), 403);
  assert.equal(await join(guest, 'guest@example.com', 'a-wrong-code-that-is-long-enough'), 403);
  assert.equal(await join(guest, 'guest@example.com', ''), 403);
  assert.equal(await join(guest, 'someone-else@example.com', CODE), 403);
  assert.equal(await join(null, 'guest@example.com', CODE), 403);
  assert.equal(await join(as('guest@example.com', false), 'guest@example.com', CODE), 403);
  assert.equal(await call(guest, 'PATCH', '/joined/guest@example.com', { ...code(CODE), more: { stringValue: 'x' } }), 403);
  assert.equal(await join(guest, 'guest@example.com', CODE), 200);
  for (const doc of ['/tree/info', '/tree/data']) assert.equal(await call(guest, 'GET', doc), 200);
  assert.equal(await call(stranger, 'GET', '/tree/data'), 403);
  // They cannot see the list, the link, or who else joined, and cannot change their own entry.
  for (const doc of ['/access/people', '/access/invite', '/joined', '/joined/guest@example.com']) assert.equal(await call(guest, 'GET', doc), 403, doc);
  assert.equal(await call(guest, 'PATCH', '/joined/guest@example.com', code(CODE)), 403);
  assert.equal(await call(guest, 'DELETE', '/joined/guest@example.com'), 403);
});
test('the owner sees who joined and can remove them; turning the link off stops new people only', { skip }, async () => {
  assert.equal(await call(owner, 'GET', '/joined'), 200);
  assert.equal(await call(owner, 'DELETE', '/access/invite'), 200);
  assert.equal(await call(guest, 'GET', '/tree/data'), 200); // already in
  assert.equal(await join(stranger, 'stranger@example.com', CODE), 403);
  assert.equal(await join(stranger, 'stranger@example.com', ''), 403);
  assert.equal(await call(owner, 'DELETE', '/joined/guest@example.com'), 200);
  assert.equal(await call(guest, 'GET', '/tree/data'), 403);
  assert.equal(await join(guest, 'guest@example.com', CODE), 403); // the old link no longer works
  // A new link has a new code.
  assert.equal(await call(owner, 'PATCH', '/access/invite', code(`${CODE}-2`)), 200);
  assert.equal(await join(guest, 'guest@example.com', CODE), 403);
  assert.equal(await call(owner, 'DELETE', '/access/invite'), 200);
});
