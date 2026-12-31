// The recipes are not in this repo or on this page: they are typed up from books their owner
// has. They sit in a private database, a shelf for each person on its list, and it answers a
// person only for their own shelf; firestore.recipes.rules is what enforces that, not this
// script. These are the few calls the page makes to it.
import { CONFIG } from '/account.js';

const DOCS = `projects/${CONFIG.projectId}/databases/recipes/documents`;
const API = 'https://firestore.googleapis.com/v1/';

// The shared sign-in cookie is traded for a short-lived token, kept only in this tab's memory.
let held = null;
async function token() {
  if (held && held.until > Date.now()) return held.token;
  const mint = await fetch('/api/session/token', { method: 'POST' });
  if (mint.status === 401) return null; // signed out
  if (!mint.ok) throw new Error(`session ${mint.status}`);
  const { token: custom } = await mint.json();
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${CONFIG.apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: custom, returnSecureToken: true }),
  });
  if (!res.ok) throw new Error(`sign-in ${res.status}`);
  const { idToken, expiresIn } = await res.json();
  held = { token: idToken, until: Date.now() + (expiresIn - 60) * 1000 };
  return idToken;
}
export const forget = () => (held = null);

/**
 * A document's fields. Null for someone who is signed out or whom the database refuses, and
 * MISSING for a document that is not there: only someone on the list is told that much, so the
 * two are different answers.
 */
const MISSING = {};
async function doc(path) {
  const key = await token();
  if (!key) return null;
  const res = await fetch(`${API}${DOCS}/${path}`, { cache: 'no-store', headers: { Authorization: `Bearer ${key}` } });
  if (res.status === 403) return null;
  if (res.status === 404) return MISSING;
  if (!res.ok) throw new Error(`database ${res.status}`);
  return (await res.json()).fields ?? {};
}
const json = (fields) => (fields?.json ? JSON.parse(fields.json.stringValue) : null);
const picture = (fields) => (fields?.jpeg ? `data:image/jpeg;base64,${fields.jpeg.bytesValue}` : null);

/** Who is signed in, as the database knows them: their shelf is kept under their email. */
const email = (key) => JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email?.toLowerCase() ?? '';
const mine = (key) => `shelves/${encodeURIComponent(email(key))}`;
/** A document on this person's own shelf. */
const own = async (path) => {
  const key = await token();
  return key ? doc(`${mine(key)}/${path}`) : null;
};

/**
 * This person's shelf: { synced, books, recipes }, each recipe with what the list and the
 * filters need. Null for someone who is signed out or not on the list. Someone on the list
 * with no recipes of their own yet has no list, which is an empty shelf and not a closed one.
 */
export async function shelf() {
  const fields = await own('shelf/index');
  return fields === MISSING ? { synced: '', books: {}, recipes: [] } : json(fields);
}
/**
 * Whether this person may have a shelf. Asks for one small document that holds nothing of a
 * recipe; it need not be there, since the database only says "not there" to someone on the list.
 */
export const mayOpen = async () => (await doc('shelf/info')) !== null;
/** One recipe's ingredients, steps and notes. */
export const recipe = async (id) => json(await own(`recipe/${encodeURIComponent(id)}`));
/** One recipe's photo, as an address an <img> can show. */
export const photo = async (id) => picture(await own(`photo/${encodeURIComponent(id)}`));

/** The small pictures beside the list, many at once: { id: address }. */
export async function thumbs(ids) {
  const key = await token();
  if (!key || !ids.length) return {};
  const res = await fetch(`${API}projects/${CONFIG.projectId}/databases/recipes/documents:batchGet`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: ids.map((id) => `${DOCS}/shelves/${email(key)}/thumb/${id}`) }),
  });
  if (!res.ok) return {};
  const found = {};
  for (const { found: d } of await res.json()) if (d?.fields?.jpeg) found[d.name.split('/').pop()] = picture(d.fields);
  return found;
}

/* ---- How this person has organized their recipes: the one thing the page writes. ---- */

const strings = (value) => (value?.arrayValue?.values ?? []).map((v) => v.stringValue);
const list = (names) => ({ arrayValue: { values: names.map((stringValue) => ({ stringValue })) } });

/** What this person has starred, grouped and labelled: { id: { star, groups, labels } }. */
export async function marks() {
  const key = await token();
  const found = {};
  if (!key) return found;
  let next = '';
  do {
    const res = await fetch(`${API}${DOCS}/${mine(key)}/mark?pageSize=300${next && `&pageToken=${encodeURIComponent(next)}`}`, { cache: 'no-store', headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`database ${res.status}`);
    const page = await res.json();
    for (const d of page.documents ?? [])
      found[decodeURIComponent(d.name.split('/').pop())] = { star: d.fields?.star?.booleanValue === true, groups: strings(d.fields?.groups), labels: strings(d.fields?.labels) };
    next = page.nextPageToken ?? '';
  } while (next);
  return found;
}

/**
 * Keep how a recipe is organized: any of { star, groups, labels }, leaving the rest as it was.
 * Throws if the database did not take it.
 */
export async function saveMark(id, change) {
  const key = await token();
  if (!key) throw new Error('signed out');
  const fields = {};
  if ('star' in change) fields.star = { booleanValue: change.star };
  if ('groups' in change) fields.groups = list(change.groups);
  if ('labels' in change) fields.labels = list(change.labels);
  const mask = Object.keys(fields).map((f) => `updateMask.fieldPaths=${f}`).join('&');
  const res = await fetch(`${API}${DOCS}/${mine(key)}/mark/${encodeURIComponent(id)}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
}
