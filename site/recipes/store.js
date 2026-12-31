// The recipes are not in this repo or on this page: they are typed up from books we own. They
// sit in a private database that answers only the people on its list; firestore.recipes.rules
// is what enforces that, not this script. These are the few calls the page makes to it.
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

/**
 * The shelf: { synced, books, recipes }, each recipe with what the list and the filters need.
 * Null for someone who is signed out or not on the list. Before the sheet has been sent for the
 * first time there is no list yet, which is an empty shelf and not a closed one.
 */
export async function shelf() {
  const fields = await doc('shelf/index');
  return fields === MISSING ? { synced: '', books: {}, recipes: [] } : json(fields);
}
/**
 * Whether this person may open the shelf. Asks for one small document, not the whole list; it
 * need not be there, since the database only says "not there" to someone on the list.
 */
export const mayOpen = async () => (await doc('shelf/info')) !== null;
/** One recipe's ingredients, steps and notes. */
export const recipe = async (id) => json(await doc(`recipe/${encodeURIComponent(id)}`));
/** One recipe's photo, as an address an <img> can show. */
export const photo = async (id) => picture(await doc(`photo/${encodeURIComponent(id)}`));

/** The small pictures beside the list, many at once: { id: address }. */
export async function thumbs(ids) {
  const key = await token();
  if (!key || !ids.length) return {};
  const res = await fetch(`${API}projects/${CONFIG.projectId}/databases/recipes/documents:batchGet`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ documents: ids.map((id) => `${DOCS}/thumb/${id}`) }),
  });
  if (!res.ok) return {};
  const found = {};
  for (const { found: d } of await res.json()) if (d?.fields?.jpeg) found[d.name.split('/').pop()] = picture(d.fields);
  return found;
}

/* ---- How recipes are organized: the one thing the page writes. Groups are shared by
   everyone on the list; stars and labels are each person's own. ---- */

const strings = (value) => (value?.arrayValue?.values ?? []).map((v) => v.stringValue);
const list = (names) => ({ arrayValue: { values: names.map((stringValue) => ({ stringValue })) } });
/** Who is signed in, as the database knows them. */
const uid = (key) => JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_id;

async function all(key, path) {
  const docs = [];
  let next = '';
  do {
    const res = await fetch(`${API}${DOCS}/${path}?pageSize=300${next && `&pageToken=${encodeURIComponent(next)}`}`, { cache: 'no-store', headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`database ${res.status}`);
    const page = await res.json();
    for (const d of page.documents ?? []) docs.push([decodeURIComponent(d.name.split('/').pop()), d.fields ?? {}]);
    next = page.nextPageToken ?? '';
  } while (next);
  return docs;
}

/** Everything that has been grouped, and what this person starred and labelled: { id: { star, groups, labels } }. */
export async function marks() {
  const key = await token();
  const found = {};
  if (!key) return found;
  const [shared, mine] = await Promise.all([all(key, 'mark'), all(key, `person/${uid(key)}/mark`)]);
  for (const [id, fields] of shared) found[id] = { groups: strings(fields.groups) };
  for (const [id, fields] of mine) found[id] = { ...found[id], star: fields.star?.booleanValue === true, labels: strings(fields.labels) };
  return found;
}

async function save(path, fields) {
  const key = await token();
  if (!key) throw new Error('signed out');
  const res = await fetch(`${API}${DOCS}/${path.replace('{me}', uid(key))}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) throw new Error(`database ${res.status}`);
}
/** Keep the groups a recipe is in, for everyone. Throws if the database did not take it. */
export const saveGroups = (id, groups) => save(`mark/${encodeURIComponent(id)}`, { groups: list(groups) });
/**
 * Keep this person's own star and labels for a recipe. Their name goes beside them so the
 * sheet can say whose they are.
 */
export async function saveMine(id, { star, labels }, name) {
  await save(`person/{me}/mark/${encodeURIComponent(id)}`, { star: { booleanValue: star }, labels: list(labels) });
  await save('person/{me}', { name: { stringValue: String(name ?? '').slice(0, 80) } }).catch(() => {});
}
