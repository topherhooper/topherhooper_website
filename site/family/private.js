// The full family tree, living people included, is not in this repo or on this page. It is in a
// private database that answers only the people on its list; firestore.rules is what enforces
// that, not this script. This is the few calls the pages make to it.
import { CONFIG } from '/account.js';

const DOCS = `projects/${CONFIG.projectId}/databases/family/documents`;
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

async function call(path, options = {}) {
  const key = await token();
  if (!key) return null;
  const res = await fetch(`${API}${DOCS}/${path}`, {
    cache: 'no-store',
    ...options,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  if (res.status === 403 || res.status === 404) return null; // not on the list, or not there
  if (!res.ok) throw new Error(`database ${res.status}`);
  return (await res.json()).fields ?? {};
}

/** Whether this person may open the full tree. */
export const mayOpen = async () => (await call('tree/info')) !== null;
/** The full tree's data, as JSON in the shape of data.js, or null for someone who is not on the list. */
export const fullData = async () => (await call('tree/data'))?.json?.stringValue ?? null;

const emails = (doc) => doc && (doc.emails?.arrayValue?.values ?? []).map((v) => v.stringValue);
/** The emails that may open the tree. Null for everyone but the tree's owner. */
export const people = async () => emails(await call('access/people'));
export const savePeople = async (list) =>
  emails(
    await call('access/people', {
      method: 'PATCH',
      body: JSON.stringify({ fields: { emails: { arrayValue: { values: list.map((e) => ({ stringValue: e })) } } } }),
    }),
  );
