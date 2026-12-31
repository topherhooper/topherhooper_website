#!/usr/bin/env node
// The private database behind topherhooper.com/recipes, set up from a computer signed in to
// gcloud. The page only reads recipes and writes stars, groups and labels; the recipes
// themselves come from the Recipes sheet through scripts/recipes-sync.mjs.
//
//   node scripts/recipes.mjs setup <email>...   everything, once: the database, its rules, what
//                                               the sync needs, and who may open the shelf
//   node scripts/recipes.mjs rules              publish firestore.recipes.rules after a change
//   node scripts/recipes.mjs people <email>...  replace the list of who may open the shelf
//   node scripts/recipes.mjs timer <sheet id>   run the sync from Google Cloud twice an hour
//   node scripts/recipes.mjs timer off          stop that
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
  /**
   * The sync on Google Cloud's clock. GitHub's own timer for .github/workflows/recipes.yml fired
   * once in its first six hours, so this is the one that is counted on: a Cloud Scheduler job
   * that, twice an hour, starts a small Cloud Build which fetches this repo's main and runs
   * scripts/recipes-sync.mjs as the same service account the workflow uses.
   *
   * Who may do what, kept narrow: the job acts as an account of its own (recipes-timer) that
   * has no key and nothing else to do; it may start builds, and may have them run as the sync's
   * account. That account gains only the right to write logs and to ask for its own tokens.
   */
  async timer(sheet) {
    const JOB = `projects/${PROJECT}/locations/us-central1/jobs/recipes-sync`;
    const SCHEDULER = 'https://cloudscheduler.googleapis.com/v1';
    if (sheet === 'off') {
      const gone = await api('DELETE', `${SCHEDULER}/${JOB}`).catch(missing);
      return console.log(gone ? 'Stopped the timer.' : 'There was no timer.');
    }
    if (!/^[\w-]{20,}$/.test(sheet ?? '')) throw new Error('usage: recipes.mjs timer <the sheet\'s id>   (or: timer off)');
    const IAM = `https://iam.googleapis.com/v1/projects/${PROJECT}/serviceAccounts`;
    const TIMER = `recipes-timer@${PROJECT}.iam.gserviceaccount.com`;

    await api('POST', `https://serviceusage.googleapis.com/v1/projects/${PROJECT}/services:batchEnable`, {
      serviceIds: ['cloudscheduler.googleapis.com', 'cloudbuild.googleapis.com', 'iamcredentials.googleapis.com'],
    });

    // 1. The timer's own account.
    if (await api('GET', `${IAM}/${TIMER}`).catch(missing)) console.log('The timer\'s account is already there.');
    else {
      await api('POST', IAM, { accountId: 'recipes-timer', serviceAccount: { displayName: 'Recipes sync timer', description: 'Cloud Scheduler starts the recipe sync build as this. No keys.' } });
      await new Promise((r) => setTimeout(r, 8000)); // a new account takes a moment to be known everywhere
      console.log('Made the timer\'s account.');
    }

    // 2. On the project: the timer may start builds, the sync's account may write its logs.
    const policyUrl = `https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT}`;
    const policy = await api('POST', `${policyUrl}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
    let changed = false;
    for (const [role, member] of [
      ['roles/cloudbuild.builds.editor', `serviceAccount:${TIMER}`],
      ['roles/logging.logWriter', `serviceAccount:${ROBOT}`],
    ]) {
      if ((policy.bindings ?? []).some((b) => b.role === role && !b.condition && b.members?.includes(member))) continue;
      const binding = (policy.bindings ?? []).find((b) => b.role === role && !b.condition);
      if (binding) binding.members.push(member);
      else policy.bindings = [...(policy.bindings ?? []), { role, members: [member] }];
      changed = true;
    }
    if (changed) {
      policy.version = 3;
      await api('POST', `${policyUrl}:setIamPolicy`, { policy });
    }
    console.log(changed ? 'Let the timer start builds and the sync write logs.' : 'The timer can already start builds.');

    // 3. On the sync's account: the timer may run a build as it, and it may ask for its own tokens.
    const own = await api('POST', `${IAM}/${ROBOT}:getIamPolicy`, {});
    let ownChanged = false;
    for (const [role, member] of [
      ['roles/iam.serviceAccountUser', `serviceAccount:${TIMER}`],
      ['roles/iam.serviceAccountTokenCreator', `serviceAccount:${ROBOT}`],
    ]) {
      const binding = (own.bindings ?? []).find((b) => b.role === role);
      if (binding?.members?.includes(member)) continue;
      if (binding) binding.members.push(member);
      else own.bindings = [...(own.bindings ?? []), { role, members: [member] }];
      ownChanged = true;
    }
    if (ownChanged) await api('POST', `${IAM}/${ROBOT}:setIamPolicy`, { policy: own });
    console.log(ownChanged ? 'Let builds run as the sync\'s account.' : 'Builds can already run as the sync\'s account.');

    // 4. The job. Its build prints what the sync prints, counts only, to the project's own logs.
    const build = {
      steps: [
        { name: 'gcr.io/cloud-builders/git', args: ['clone', '--depth=1', 'https://github.com/topherhooper/topherhooper_website', 'site'] },
        {
          name: 'node:22',
          dir: 'site',
          entrypoint: 'bash',
          args: ['-c', 'npm install --no-save --no-audit --no-fund sharp@0.34 && node scripts/recipes-sync.mjs'],
          env: [`RECIPES_SHEET=${sheet}`, `RECIPES_ROBOT=${ROBOT}`],
        },
      ],
      timeout: '600s',
      serviceAccount: `projects/${PROJECT}/serviceAccounts/${ROBOT}`,
      options: { logging: 'CLOUD_LOGGING_ONLY' },
      tags: ['recipes-sync'],
    };
    const job = {
      name: JOB,
      description: 'Sends the Recipes sheet to topherhooper.com/recipes (topherhooper_website scripts/recipes.mjs timer).',
      schedule: '17,47 * * * *',
      timeZone: 'Etc/UTC',
      attemptDeadline: '60s',
      httpTarget: {
        uri: `https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/builds`,
        httpMethod: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: Buffer.from(JSON.stringify(build)).toString('base64'),
        oauthToken: { serviceAccountEmail: TIMER, scope: 'https://www.googleapis.com/auth/cloud-platform' },
      },
    };
    if (await api('GET', `${SCHEDULER}/${JOB}`).catch(missing)) await api('PATCH', `${SCHEDULER}/${JOB}`, job);
    else await api('POST', `${SCHEDULER}/projects/${PROJECT}/locations/us-central1/jobs`, job);
    console.log('The timer is set: the sync runs at :17 and :47. Starting it once now...');

    // 5. Once now, and wait to see that it worked.
    const since = new Date(Date.now() - 5000).toISOString();
    await api('POST', `${SCHEDULER}/${JOB}:run`, {});
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 6000));
      const { builds: recent = [] } = await api('GET', `https://cloudbuild.googleapis.com/v1/projects/${PROJECT}/builds?pageSize=20`);
      const builds = recent.filter((b) => b.tags?.includes('recipes-sync') && b.createTime > since);
      const status = builds[0]?.status;
      if (!status || ['QUEUED', 'WORKING', 'PENDING'].includes(status)) continue;
      return console.log(status === 'SUCCESS' ? 'It ran: the first build succeeded.' : `The first build ended ${status}: ${builds[0].statusDetail ?? ''}\n  ${builds[0].logUrl}`);
    }
    const state = await api('GET', `${SCHEDULER}/${JOB}`);
    console.log(`No build finished in four minutes. The job's last try said: ${JSON.stringify(state.status ?? {})}`);
  },
  async status() {
    const rules = await api('GET', `${RULES}/projects/${PROJECT}/releases/cloud.firestore/recipes`).catch(missing);
    const [info, state, people, last] = await Promise.all(['shelf/info', 'sync/state', 'access/people', 'sync/last'].map(read));
    const owners = Object.values((state?.fields?.json ? JSON.parse(state.fields.json.stringValue) : {}).owners ?? {});
    console.log(`rules: ${rules ? rules.updateTime : 'not published'}`);
    console.log(`shelves: ${info ? `${owners.length}, holding ${owners.reduce((n, o) => n + Object.keys(o.recipes ?? {}).length, 0)} recipes, sent ${info.fields?.synced?.timestampValue}` : 'nothing sent yet'}`);
    console.log(`people: ${people?.fields?.emails?.arrayValue?.values?.length ?? 0}`);
    if (last) console.log(`last run: ${last.fields?.ok?.booleanValue ? 'worked' : 'FAILED'}, ${last.fields?.at?.timestampValue}, from ${last.fields?.from?.stringValue}\n  ${(last.fields?.said?.stringValue ?? '').replace(/\n/g, '\n  ')}`);
    const job = await api('GET', `https://cloudscheduler.googleapis.com/v1/projects/${PROJECT}/locations/us-central1/jobs/recipes-sync`).catch(() => null);
    console.log(`timer: ${job ? `${job.state}, last tried ${job.lastAttemptTime ?? 'never'}${job.status?.code ? ` (failed, code ${job.status.code})` : ''}` : 'not set'}`);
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
