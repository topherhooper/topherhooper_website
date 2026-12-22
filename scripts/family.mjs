#!/usr/bin/env node
// The private database behind topherhooper.com/family/full. The page only reads the tree and
// edits the list of people; everything else is done here.
//
//   node scripts/family.mjs create          make the "family" database (once)
//   node scripts/family.mjs rules           publish firestore.rules
//   node scripts/family.mjs owner <email>   whose tree it is: they edit the list on the page
//   node scripts/family.mjs tree <file>     put the tree in: one JSON file, in the shape of site/family/data.js
//   node scripts/family.mjs status          what is there now
//
// It acts as whoever `gcloud auth login` signed in. No dependencies on purpose. The tree names
// living people: keep its file outside this repo, which is public.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'fluted-citizen-269819';
const DB = `projects/${PROJECT}/databases/family`;
const FIRESTORE = 'https://firestore.googleapis.com/v1';
const RULES = 'https://firebaserules.googleapis.com/v1';
const LIMIT = 1_000_000; // Firestore's largest document is 1 MiB

// Only the first line is the token: on Windows, a script set to run in every command prompt can
// print more after it.
let cached;
const token = () => (cached ??= execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim().split(/\r?\n/)[0].trim());
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token()}`, 'x-goog-user-project': PROJECT, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${method} ${url.split('?')[0]}: ${res.status} ${text.slice(0, 400)}`), { status: res.status });
  return text ? JSON.parse(text) : {};
}
const missing = (err) => {
  if (err.status !== 404) throw err;
  return null;
};
const put = (path, fields) => api('PATCH', `${FIRESTORE}/${DB}/documents/${path}`, { fields });
const read = (path) => api('GET', `${FIRESTORE}/${DB}/documents/${path}`).catch(missing);

const commands = {
  async create() {
    if (await api('GET', `${FIRESTORE}/${DB}`).catch(missing)) return console.log('The database is already there.');
    let work = await api('POST', `${FIRESTORE}/projects/${PROJECT}/databases?databaseId=family`, {
      type: 'FIRESTORE_NATIVE',
      locationId: 'us-central1',
      deleteProtectionState: 'DELETE_PROTECTION_ENABLED',
    });
    while (!work.done) {
      await new Promise((r) => setTimeout(r, 2000));
      work = await api('GET', `${FIRESTORE}/${work.name}`);
    }
    if (work.error) throw new Error(work.error.message);
    console.log('Made the database. Nobody can read it until the rules are published.');
  },
  async rules() {
    const content = readFileSync(join(root, 'firestore.rules'), 'utf8');
    const { name: rulesetName } = await api('POST', `${RULES}/projects/${PROJECT}/rulesets`, {
      source: { files: [{ name: 'firestore.rules', content }] },
    });
    const name = `projects/${PROJECT}/releases/cloud.firestore/family`;
    const there = await api('GET', `${RULES}/${name}`).catch(missing);
    if (there) await api('PATCH', `${RULES}/${name}`, { release: { name, rulesetName } });
    else await api('POST', `${RULES}/projects/${PROJECT}/releases`, { name, rulesetName });
    console.log('Published the rules to the "family" database.');
  },
  async owner(email) {
    if (!/^[^@\s]+@[^@\s]+$/.test(email ?? '')) throw new Error('usage: family.mjs owner <email>');
    await put('access/owner', { email: { stringValue: email.toLowerCase() } });
    if (!(await read('access/people'))) await put('access/people', { emails: { arrayValue: {} } });
    console.log('Set the owner.');
  },
  async tree(file) {
    if (!file) throw new Error('usage: family.mjs tree <file>');
    if (!relative(root, resolve(file)).startsWith('..')) throw new Error('That file is inside this public repo. Keep it somewhere else.');
    const json = readFileSync(file, 'utf8');
    const size = Buffer.byteLength(json);
    let data;
    try {
      data = JSON.parse(json);
    } catch {
      throw new Error('That is not a JSON file.');
    }
    for (const part of ['PLACES', 'PEOPLE', 'KIN', 'STORIES', 'WHY']) if (!data[part]) throw new Error(`The file has no ${part}.`);
    if (size > LIMIT) throw new Error(`The file is ${size} bytes; the most it can be is ${LIMIT}.`);
    await put('tree/data', { json: { stringValue: json } });
    await put('tree/info', { updated: { timestampValue: new Date().toISOString() } });
    console.log(`Put the tree in: ${data.PEOPLE.length} people, ${Math.round(size / 1024)} KB.`);
  },
  async status() {
    const [info, owner, people] = await Promise.all(['tree/info', 'access/owner', 'access/people'].map(read));
    const rules = await api('GET', `${RULES}/projects/${PROJECT}/releases/cloud.firestore/family`).catch(missing);
    console.log(`rules: ${rules ? rules.updateTime : 'not published'}`);
    console.log(`tree: ${info ? info.fields.updated.timestampValue : 'none'}`);
    console.log(`owner: ${owner ? 'set' : 'not set'}`);
    console.log(`people: ${people?.fields?.emails?.arrayValue?.values?.length ?? 0}`);
  },
};

const [name, arg] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error('usage: node scripts/family.mjs create | rules | owner <email> | tree <file> | status');
  process.exit(1);
}
commands[name](arg).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
