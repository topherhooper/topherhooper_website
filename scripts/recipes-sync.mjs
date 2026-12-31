#!/usr/bin/env node
// Copies the Recipes sheet into the private database behind topherhooper.com/recipes, and the
// stars, groups and labels set on the page back into the sheet so Claude can see them when it
// plans a meal. The sheet stays the one place a recipe is written or changed.
//
// A shelf each: a row's "Added by" column holds the email of the person whose recipe it is, and
// the row goes to that person's shelf and nobody else's. A row that names no one goes nowhere.
//
// It runs on a timer, as the service account the sheet and its photos folder are shared with:
// from Google Cloud (set up by `node scripts/recipes.mjs timer`), and from
// .github/workflows/recipes.yml, whose own timer GitHub often skips. Needs RECIPES_SHEET (the
// sheet's id) and either GOOGLE_TOKEN (an access token for Sheets, Drive and Firestore) or, on
// Google Cloud, RECIPES_ROBOT (the service account to get one as). `--dry` reads and reports
// without writing.
//
// This repo and its workflow logs are public, and the recipes are from published books. So
// nothing here prints a title, an ingredient, a name or an id from the sheet: counts only.
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const PROJECT = 'fluted-citizen-269819';
const DOCS = `projects/${PROJECT}/databases/recipes/documents`;
const FIRESTORE = 'https://firestore.googleapis.com/v1';
const LIMIT = 900_000; // Firestore's largest document is 1 MiB
const COURSES = ['Full meal', 'Main', 'Side', 'Breakfast', 'Baking', 'Dessert'];
/** The columns the page owns. The sync fills them in; nobody types in them. */
export const MARK_COLUMNS = ['Groups', 'Starred', 'Labels'];

/* ---- What the sheet says, as the page wants it. No network in this half. ---- */

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
const whole = (text) => Number.parseInt(String(text ?? '').replace(/[^\d]*(\d+).*/, '$1'), 10) || 0;
const list = (text, lower) =>
  String(text ?? '')
    .split(',')
    .map((s) => (lower ? s.trim().toLowerCase() : s.trim()))
    .filter(Boolean);
/** "main", "Mains" and "MAIN" are all Main; a course of our own is kept as written. */
function course(text) {
  const said = String(text ?? '').trim();
  const known = COURSES.find((c) => c.toLowerCase() === said.toLowerCase() || `${c.toLowerCase()}s` === said.toLowerCase());
  return known ?? said.slice(0, 40);
}
/** Rows under a header row, as objects keyed by the header in lower case. */
function table(rows) {
  const [head = [], ...rest] = rows ?? [];
  const keys = head.map((h) => String(h).trim().toLowerCase());
  return rest.map((row) => Object.fromEntries(keys.map((k, i) => [k, String(row[i] ?? '').trim()])));
}
/** An id is what a recipe's documents and photo are named by, so it has to be a plain one. */
export const plainId = (id) => /^[A-Za-z0-9_-]{1,40}$/.test(id);

/** Whose a row is: the email in its "Added by" column, in lower case, or '' if it names no one. */
export function ownerOf(text) {
  const email = String(text ?? '').trim().toLowerCase();
  return /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email) && email.length <= 120 ? email : '';
}

/**
 * The shelves from the sheet's two tabs, one per person named in "Added by": { email: shelf }.
 * A shelf's `index` is the one document its list is drawn from (with only the books its own
 * recipes are from), and `details` is a recipe's ingredients, steps and notes by id. A row
 * with no usable id or no title is left out and counted in `skipped`, and one that names no
 * owner in `unowned`; of two rows with the same id, the first wins, whoever's they are.
 */
export function shelvesFrom(recipeRows, bookRows) {
  const all = shelfFrom(recipeRows, bookRows, true);
  const shelves = {};
  for (const r of all.index.recipes) {
    const email = all.owners[r.id];
    const mine = (shelves[email] ??= { index: { books: {}, recipes: [] }, details: {} });
    mine.index.recipes.push(r);
    mine.details[r.id] = all.details[r.id];
    if (all.index.books[r.book]) mine.index.books[r.book] = all.index.books[r.book];
  }
  return { shelves, skipped: all.skipped, unowned: all.unowned };
}

/**
 * Every usable row as one shelf. With `owned`, rows that name no owner are left out and counted
 * in `unowned`, and `owners` says whose each of the rest is.
 */
export function shelfFrom(recipeRows, bookRows, owned = false) {
  const books = {};
  for (const b of table(bookRows)) if (b.book) books[b.book] = { title: b['full title'] || b.book, author: b.author ?? '' };
  const recipes = [];
  const details = {};
  const owners = {};
  let skipped = 0;
  let unowned = 0;
  for (const r of table(recipeRows)) {
    if (!r.id && !r.title) continue; // an empty row
    if (!plainId(r.id) || !r.title || details[r.id]) {
      skipped++;
      continue;
    }
    if (owned && !ownerOf(r['added by'])) {
      unowned++;
      continue;
    }
    owners[r.id] = ownerOf(r['added by']);
    recipes.push({
      id: r.id,
      title: r.title,
      book: r.book ?? '',
      page: r.page ?? '',
      serves: whole(r.serves),
      hands: whole(r['hands-on min']),
      total: whole(r['total min']),
      course: course(r.course),
      tags: list(r.tags, true),
      main: list(r['main ingredients'], true),
      cooked: r['last cooked'] ?? '',
      added: r.added ?? '',
      checked: Boolean(r.checked),
      photo: '',
    });
    details[r.id] = { ingredients: r.ingredients ?? '', steps: r.steps ?? '', notes: r.notes ?? '' };
  }
  return { index: { books, recipes }, details, skipped, unowned, owners };
}

/** Which recipe a file in the photos folder is of: its name starts with the id (R012.jpg, r012 tacos.png). */
export function photoIdOf(name, ids) {
  const stem = String(name).replace(/\.[^.]*$/, '').toLowerCase();
  // The longest id that fits, so R12 does not claim R120's photo.
  return [...ids].sort((a, b) => b.length - a.length).find((id) => stem === id.toLowerCase() || new RegExp(`^${id.toLowerCase()}[^a-z0-9]`).test(stem)) ?? null;
}

/**
 * What the page's columns should hold, row by row. `marks` is { id: { star, groups, labels } },
 * each recipe's as its owner set them. Returns null when the sheet has none of those columns or
 * they already say it; otherwise, for each column that differs, { col, values } with one value
 * per row under the header.
 */
export function marksForSheet(recipeRows, marks) {
  const [head = [], ...rows] = recipeRows ?? [];
  const at = (name) => head.findIndex((h) => String(h).trim().toLowerCase() === name.toLowerCase());
  const id = at('ID');
  if (id < 0) return null;
  const say = {
    Groups: (id) => (marks[id]?.groups ?? []).join(', '),
    Starred: (id) => (marks[id]?.star ? 'yes' : ''),
    Labels: (id) => (marks[id]?.labels ?? []).join(', '),
  };
  const out = {};
  for (const name of MARK_COLUMNS) {
    const col = at(name);
    if (col < 0) continue;
    const want = rows.map((row) => say[name](String(row[id] ?? '').trim()));
    if (want.some((v, i) => v !== String(rows[i][col] ?? ''))) out[name] = { col, values: want };
  }
  return Object.keys(out).length ? out : null;
}

/** A1 letters for a column counted from 0: 0 is A, 26 is AA. */
export function letters(col) {
  let s = '';
  for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/**
 * What to write and what to remove, given what was sent last time. `state` and the returned
 * `next` are { index, recipes: { id: hash }, photos: { id: version } }.
 */
export function plan(shelf, photoVersions, state = {}) {
  const was = { recipes: {}, photos: {}, ...state };
  const next = { index: '', recipes: {}, photos: {} };
  const ids = shelf.index.recipes.map((r) => r.id);
  for (const r of shelf.index.recipes) {
    next.recipes[r.id] = hash(shelf.details[r.id]);
    if (photoVersions[r.id]) next.photos[r.id] = r.photo = photoVersions[r.id];
  }
  next.index = hash(shelf.index);
  return {
    next,
    index: next.index !== was.index,
    recipes: ids.filter((id) => next.recipes[id] !== was.recipes[id]),
    photos: ids.filter((id) => next.photos[id] && next.photos[id] !== was.photos[id]),
    goneRecipes: Object.keys(was.recipes).filter((id) => !(id in next.recipes)),
    gonePhotos: Object.keys(was.photos).filter((id) => !(id in next.photos)),
  };
}

/* ---- The network half. ---- */

/**
 * On Google Cloud there is no token handed in: the machine's own account asks for one as the
 * sync's service account, with the reach the sheet, the photos and the database need.
 */
async function minted(robot) {
  const meta = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token', { headers: { 'Metadata-Flavor': 'Google' } });
  if (!meta.ok) throw new Error(`metadata token: ${meta.status}`);
  const res = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${robot}:generateAccessToken`, {
    method: 'POST',
    headers: { authorization: `Bearer ${(await meta.json()).access_token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ lifetime: '600s', scope: ['spreadsheets', 'drive.readonly', 'datastore'].map((s) => `https://www.googleapis.com/auth/${s}`) }),
  });
  if (!res.ok) throw new Error(`token as the sync's account: ${res.status}`);
  return (await res.json()).accessToken;
}

async function main() {
  const sheet = process.env.RECIPES_SHEET;
  const dry = process.argv.includes('--dry');
  const token = process.env.GOOGLE_TOKEN || (process.env.RECIPES_ROBOT && (await minted(process.env.RECIPES_ROBOT)));
  if (!token || !sheet) throw new Error('Set RECIPES_SHEET, and GOOGLE_TOKEN or RECIPES_ROBOT.');

  // Errors say where and what status, never the body: Google's error text can quote a cell.
  async function api(method, url, body, raw) {
    const res = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (res.status === 404 && method !== 'POST') return null;
    if (!res.ok) throw new Error(`${method} ${new URL(url).hostname}${new URL(url).pathname.replace(/[^/]*(%40|@)[^/]*|[^/]{16,}/g, '…')}: ${res.status}`); // never an email or an id
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  }
  const put = (path, fields) => api('PATCH', `${FIRESTORE}/${DOCS}/${path}`, { fields });
  const drop = (path) => api('DELETE', `${FIRESTORE}/${DOCS}/${path}`);
  const json = (value) => ({ json: { stringValue: JSON.stringify(value) } });

  // What this run said, kept in the database as well as printed, so that `recipes.mjs status`
  // can show how the last run went wherever it ran. Counts and a status code, as above.
  const said = [];
  const say = (line) => (said.push(line), console.log(line));
  const note = (ok) =>
    put('sync/last', {
      at: { timestampValue: new Date().toISOString() },
      ok: { booleanValue: ok },
      from: { stringValue: process.env.RECIPES_ROBOT ? 'Google Cloud' : 'GitHub' },
      said: { stringValue: said.join('\n').slice(0, 2000) },
    });
  try {
    await work();
    if (!dry) await note(process.exitCode !== 1);
  } catch (err) {
    said.push(err.message);
    if (!dry) await note(false).catch(() => {});
    throw err;
  }

  async function work() {

  const SHEETS = `https://sheets.googleapis.com/v4/spreadsheets/${sheet}`;
  const tabs = await api('GET', `${SHEETS}/values:batchGet?ranges=Recipes&ranges=Books`);
  const [recipeRows, bookRows] = tabs.valueRanges.map((v) => v.values ?? []);
  const { shelves, skipped, unowned } = shelvesFrom(recipeRows, bookRows);
  const ids = Object.values(shelves).flatMap((s) => s.index.recipes.map((r) => r.id));

  // Every picture the account can see is one that was shared with it for this: the photos folder.
  const files = [];
  let pageToken = '';
  do {
    const q = encodeURIComponent("mimeType contains 'image/' and trashed = false");
    const page = await api('GET', `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=1000&fields=nextPageToken,files(id,name,md5Checksum,modifiedTime)&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken && `&pageToken=${pageToken}`}`);
    files.push(...(page.files ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  const pictures = {}; // id → the newest file named for it
  for (const file of files) {
    const id = photoIdOf(file.name, ids);
    if (id && (!pictures[id] || file.modifiedTime > pictures[id].modifiedTime)) pictures[id] = file;
  }
  const versions = Object.fromEntries(Object.entries(pictures).map(([id, file]) => [id, (file.md5Checksum ?? hash(file.modifiedTime)).slice(0, 12)]));

  const stateDoc = await api('GET', `${FIRESTORE}/${DOCS}/sync/state`);
  const state = stateDoc?.fields?.json ? JSON.parse(stateDoc.fields.json.stringValue) : {};
  const was = state.owners ?? {};
  say(`sheet: ${ids.length} recipes on ${Object.keys(shelves).length} shelves, ${skipped} rows skipped, ${unowned} rows with no "Added by", ${Object.keys(pictures).length} photos`);

  const strings = (v) => (v?.arrayValue?.values ?? []).map((x) => x.stringValue);
  async function every(path) {
    const docs = [];
    let next = '';
    do {
      const page = await api('GET', `${FIRESTORE}/${DOCS}/${path}?pageSize=300${next && `&pageToken=${encodeURIComponent(next)}`}`);
      for (const d of page?.documents ?? []) docs.push([decodeURIComponent(d.name.split('/').pop()), d.fields ?? {}]);
      next = page?.nextPageToken ?? '';
    } while (next);
    return docs;
  }

  const sent = { lists: 0, recipes: 0, photos: 0, failed: 0, removed: 0 };
  const owners = {};
  let sharp;
  // Everyone with a shelf now, and everyone who had one: a shelf whose last recipe went is emptied.
  for (const email of new Set([...Object.keys(shelves), ...Object.keys(was)])) {
    const shelf = shelves[email] ?? { index: { books: {}, recipes: [] }, details: {} };
    const at = `shelves/${encodeURIComponent(email)}`;
    const todo = plan(shelf, versions, was[email]);
    const size = Buffer.byteLength(JSON.stringify(shelf.index));
    if (size > LIMIT) throw new Error(`A list is ${size} bytes; the most one document holds is ${LIMIT}.`);
    let failed = 0;
    if (!dry) {
      for (const id of todo.recipes) await put(`${at}/recipe/${id}`, json(shelf.details[id]));
      for (const id of todo.photos) {
        try {
          sharp ??= (await import('sharp')).default;
          const original = await api('GET', `https://www.googleapis.com/drive/v3/files/${pictures[id].id}?alt=media&supportsAllDrives=true`, null, true);
          const upright = sharp(original, { failOn: 'none' }).rotate();
          let big = await upright.clone().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
          if (big.length > 600_000) big = await upright.clone().resize(1100, 1100, { fit: 'inside' }).jpeg({ quality: 60, mozjpeg: true }).toBuffer();
          const small = await upright.clone().resize(160, 160, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
          await put(`${at}/photo/${id}`, { jpeg: { bytesValue: big.toString('base64') } });
          await put(`${at}/thumb/${id}`, { jpeg: { bytesValue: small.toString('base64') } });
        } catch {
          // A picture that cannot be read (a format the resizer does not know) is left for next time.
          failed++;
          delete todo.next.photos[id];
          shelf.index.recipes.find((r) => r.id === id).photo = '';
        }
      }
      if (failed) todo.next.index = hash(shelf.index);
      if (todo.index || failed) {
        if (shelf.index.recipes.length) await put(`${at}/shelf/index`, json({ synced: new Date().toISOString(), ...shelf.index }));
        else await drop(`${at}/shelf/index`);
      }
      for (const id of todo.goneRecipes) await drop(`${at}/recipe/${id}`);
      for (const id of [...todo.goneRecipes, ...todo.gonePhotos]) {
        await drop(`${at}/photo/${id}`);
        await drop(`${at}/thumb/${id}`);
      }
    }
    if (shelf.index.recipes.length) owners[email] = todo.next;
    sent.lists += todo.index || failed ? 1 : 0;
    sent.recipes += todo.recipes.length;
    sent.photos += todo.photos.length - failed;
    sent.failed += failed;
    sent.removed += todo.goneRecipes.length;
  }

  // Before 2026-12-31 there was one shelf, shared. What it held is taken away, once.
  let old = 0;
  if (state.recipes || state.index) {
    const paths = ['shelf/index', ...Object.keys(state.recipes ?? {}).flatMap((id) => [`recipe/${id}`, `photo/${id}`, `thumb/${id}`])];
    if (!dry) {
      for (const [id] of await every('mark')) paths.push(`mark/${encodeURIComponent(id)}`);
      for (const [uid] of await every('person')) {
        for (const [id] of await every(`person/${uid}/mark`)) paths.push(`person/${uid}/mark/${encodeURIComponent(id)}`);
        paths.push(`person/${uid}`);
      }
      for (const path of paths) await drop(path);
    }
    old = paths.length;
  }

  const changed = sent.lists || sent.recipes || sent.photos || sent.removed || old || JSON.stringify(owners) !== JSON.stringify(was);
  if (!dry && changed) {
    // The front page asks for this small one to learn whether to put up the Recipes sign.
    await put('shelf/info', { synced: { timestampValue: new Date().toISOString() } });
    await put('sync/state', json({ owners }));
  }
  say(
    `site: ${sent.lists} lists sent, ${sent.recipes} recipes sent, ${sent.photos} photos sent, ${sent.failed} photos unreadable, ${sent.removed} recipes removed${old ? `, ${old} documents of the old shared shelf removed` : ''}${dry ? ' (dry run: nothing written)' : ''}`,
  );

  // The other way: how each person organized their own recipes, into the sheet's own columns.
  const marks = {};
  for (const email of Object.keys(shelves))
    for (const [id, m] of await every(`shelves/${encodeURIComponent(email)}/mark`))
      if (shelves[email].details[id]) marks[id] = { star: m.star?.booleanValue === true, groups: strings(m.groups), labels: strings(m.labels) };
  const back = marksForSheet(recipeRows, marks);
  if (back && !dry) {
    const data = Object.values(back).map(({ col, values }) => ({ range: `Recipes!${letters(col)}2:${letters(col)}${values.length + 1}`, values: values.map((v) => [v]) }));
    await api('POST', `${SHEETS}/values:batchUpdate`, { valueInputOption: 'RAW', data });
  }
  say(`sheet: ${back ? `${Object.keys(back).length} of its organizing columns ${dry ? 'would be' : ''} updated` : 'organizing columns unchanged'}`);
  if (sent.failed) process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
