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

/** The database's answer, or null for someone it refuses and for what is not there. */
async function ask(path, options = {}) {
  const key = await token();
  if (!key) return null;
  const res = await fetch(`${API}${DOCS}/${path}`, {
    cache: 'no-store',
    ...options,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
  });
  if (res.status === 403 || res.status === 404) return null; // not on the list, or not there
  if (!res.ok) throw new Error(`database ${res.status}`);
  return res.json();
}
const call = async (path, options) => {
  const doc = await ask(path, options);
  return doc && (doc.fields ?? {});
};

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

/* ---- The invite link: a secret code in the link lets whoever has it add themselves. ---- */

const text = (code) => ({ fields: { code: { stringValue: code } } });
/** The code of the invite link that is on, or null. Only the tree's owner can read it. */
export const invite = async () => (await call('access/invite'))?.code?.stringValue ?? null;
/** Turn the invite link on with a new code, which ends any link sent before. */
export async function newInvite() {
  const code = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(18)))).replace(/\+/g, '-').replace(/\//g, '_');
  return (await call('access/invite', { method: 'PATCH', body: JSON.stringify(text(code)) }))?.code?.stringValue ?? null;
}
export const endInvite = async () => (await ask('access/invite', { method: 'DELETE' })) !== null;
/** The emails of the people who came by an invite link. Null for everyone but the owner. */
export async function joined() {
  const all = await ask('joined?pageSize=300');
  return all && (all.documents ?? []).map((d) => decodeURIComponent(d.name.split('/').pop()));
}
export const unjoin = async (email) => (await ask(`joined/${encodeURIComponent(email)}`, { method: 'DELETE' })) !== null;
/** Use an invite code: add the person who is signed in. False if the code is not the one that is on. */
export async function join(code) {
  const key = await token();
  if (!key) return false;
  // The database only lets someone in under the email of their own sign-in, in lower case.
  const { email } = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  if (!email) return false;
  const res = await fetch(`${API}${DOCS}/joined?documentId=${encodeURIComponent(email.toLowerCase())}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(text(code)),
  });
  if (res.status === 409) return true; // already in
  if (res.status === 403) return false;
  if (!res.ok) throw new Error(`database ${res.status}`);
  return true;
}
