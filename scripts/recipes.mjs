#!/usr/bin/env node
// The private database behind topherhooper.com/recipes, set up from a computer signed in to
// gcloud. The page only reads recipes and writes stars, groups and labels; the recipes
// themselves come from the Recipes sheet through scripts/recipes-sync.mjs.
//
//   node scripts/recipes.mjs setup <email>...   everything, once: the database, its rules, what
//                                               the sync needs, and who may open the shelf
//   node scripts/recipes.mjs rules              publish firestore.recipes.rules after a change
//   node scripts/recipes.mjs people <email>...  replace the list of who may open the shelf
//   node scripts/recipes.mjs status             what is there now
//
// It acts as whoever `gcloud auth login` signed in. No dependencies on purpose. Every step of
// setup can be run again: it leaves alone what is already done.
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'fluted-citizen-269819';
const DB = `projects/${PROJECT}/databases/recipes`;
/** The account the GitHub workflows run as (README, "One-time auto-deploy setup"). The sync uses it too. */
const ROBOT = `gha-home-deploy@${PROJECT}.iam.gserviceaccount.com`;
const FIRESTORE = 'https://firestore.googleapis.com/v1';
const RULES = 'https://firebaserules.googleapis.com/v1';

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
const read = (path) => api('GET', `${FIRESTORE}/${DB}/documents/${path}`).catch(missing);
const emailsOf = (args) => {
  const emails = args.map((e) => e.toLowerCase());
  for (const e of emails) if (!/^[^@\s]+@[^@\s]+$/.test(e)) throw new Error(`"${e}" is not an email.`);
  return emails;
};

const commands = {
  async setup(...args) {
    const emails = emailsOf(args);
    if (!emails.length) throw new Error('usage: recipes.mjs setup <email>...   (the Google emails of who may open the shelf)');

    // 1. The sync reads the sheet and its photos through these two.
    const on = await api('POST', `https://serviceusage.googleapis.com/v1/projects/${PROJECT}/services:batchEnable`, { serviceIds: ['sheets.googleapis.com', 'drive.googleapis.com'] });
    console.log(`Sheets and Drive: ${on.done === false ? 'turning on' : 'on'}.`);

    // 2. The database.
    if (await api('GET', `${FIRESTORE}/${DB}`).catch(missing)) console.log('The database is already there.');
    else {
      let work = await api('POST', `${FIRESTORE}/projects/${PROJECT}/databases?databaseId=recipes`, {
        type: 'FIRESTORE_NATIVE',
        locationId: 'us-central1',
        deleteProtectionState: 'DELETE_PROTECTION_ENABLED',
      });
      while (!work.done) {
        await new Promise((r) => setTimeout(r, 2000));
        work = await api('GET', `${FIRESTORE}/${work.name}`);
      }
      if (work.error) throw new Error(work.error.message);
      console.log('Made the database.');
    }
    await commands.rules();

    // 3. The sync may write to this database and to no other: the condition is what keeps the
    //    workflows' account out of the game's and the garden's.
    const policyUrl = `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT}`;
    const policy = await api('POST', `${policyUrl}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
    const member = `serviceAccount:${ROBOT}`;
    const expression = `resource.name == "${DB}"`;
    if ((policy.bindings ?? []).some((b) => b.role === 'roles/datastore.user' && b.members?.includes(member) && b.condition?.expression === expression))
      console.log('The sync can already write to the database.');
    else {
      policy.bindings = [...(policy.bindings ?? []), { role: 'roles/datastore.user', members: [member], condition: { title: 'recipes database only', expression } }];
      policy.version = 3;
      await api('POST', `${policyUrl}:setIamPolicy`, { policy });
      console.log('Let the sync write to the database.');
    }

    await commands.people(...emails);
    const robot = await api('GET', `https://iam.googleapis.com/v1/projects/${PROJECT}/serviceAccounts/${ROBOT}`).catch(missing);
    if (!robot) console.log(`\nThere is no ${ROBOT}: the sync has nobody to run as. See README, "One-time auto-deploy setup".`);
    console.log(`\nLeft to do by hand, once:\n  1. Share the Recipes sheet (as an editor) and the "Recipe photos" folder (as a viewer) with\n       ${ROBOT}\n  2. Tell the sync which sheet, which turns it on:\n       gh variable set RECIPES_SHEET --repo topherhooper/topherhooper_website --body <the sheet's id>`);
  },
  async rules() {
    const content = readFileSync(join(root, 'firestore.recipes.rules'), 'utf8');
    const { name: rulesetName } = await api('POST', `${RULES}/projects/${PROJECT}/rulesets`, {
      source: { files: [{ name: 'firestore.rules', content }] },
    });
    const name = `projects/${PROJECT}/releases/cloud.firestore/recipes`;
    const there = await api('GET', `${RULES}/${name}`).catch(missing);
    if (there) await api('PATCH', `${RULES}/${name}`, { release: { name, rulesetName } });
    else await api('POST', `${RULES}/projects/${PROJECT}/releases`, { name, rulesetName });
    console.log('Published the rules to the "recipes" database.');
  },
  async people(...args) {
    const emails = emailsOf(args);
    if (!emails.length) throw new Error('usage: recipes.mjs people <email>...   (this replaces the list)');
    await api('PATCH', `${FIRESTORE}/${DB}/documents/access/people`, { fields: { emails: { arrayValue: { values: emails.map((e) => ({ stringValue: e })) } } } });
    console.log(`${emails.length} ${emails.length === 1 ? 'person' : 'people'} may have a shelf.`);
  },
  async status() {
    const rules = await api('GET', `${RULES}/projects/${PROJECT}/releases/cloud.firestore/recipes`).catch(missing);
    const [info, state, people] = await Promise.all(['shelf/info', 'sync/state', 'access/people'].map(read));
    const owners = Object.values((state?.fields?.json ? JSON.parse(state.fields.json.stringValue) : {}).owners ?? {});
    console.log(`rules: ${rules ? rules.updateTime : 'not published'}`);
    console.log(`shelves: ${info ? `${owners.length}, holding ${owners.reduce((n, o) => n + Object.keys(o.recipes ?? {}).length, 0)} recipes, sent ${info.fields?.synced?.timestampValue}` : 'nothing sent yet'}`);
    console.log(`people: ${people?.fields?.emails?.arrayValue?.values?.length ?? 0}`);
  },
};

const [name, ...args] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error('usage: node scripts/recipes.mjs setup <email>... | rules | people <email>... | status');
  process.exit(1);
}
commands[name](...args).catch((err) => {
  console.error(err.message);
  process.exit(1);
});
