#!/usr/bin/env node
// Copies the Recipes sheet into the private database behind topherhooper.com/recipes, and the
// groups, stars and labels set on the page back into the sheet so Claude can see them when it
// plans a meal. The sheet stays the one place a recipe is written or changed.
//
// It runs on a timer in .github/workflows/recipes.yml, as the service account the sheet and its
// photos folder are shared with. Needs: GOOGLE_TOKEN (an access token for Sheets, Drive and
// Firestore) and RECIPES_SHEET (the sheet's id). `--dry` reads and reports without writing.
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
export const MARK_COLUMNS = ['Groups', 'Starred by', 'Labels by person'];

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

/**
 * The shelf from the sheet's two tabs: `index` is the one document the list is drawn from, and
 * `details` is a recipe's ingredients, steps and notes by id. A row with no usable id or no
 * title is left out and counted in `skipped`; of two rows with the same id, the first wins.
 */
export function shelfFrom(recipeRows, bookRows) {
  const books = {};
  for (const b of table(bookRows)) if (b.book) books[b.book] = { title: b['full title'] || b.book, author: b.author ?? '' };
  const recipes = [];
  const details = {};
  let skipped = 0;
  for (const r of table(recipeRows)) {
    if (!r.id && !r.title) continue; // an empty row
    if (!plainId(r.id) || !r.title || details[r.id]) {
      skipped++;
      continue;
    }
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
  return { index: { books, recipes }, details, skipped };
}

/** Which recipe a file in the photos folder is of: its name starts with the id (R012.jpg, r012 tacos.png). */
export function photoIdOf(name, ids) {
  const stem = String(name).replace(/\.[^.]*$/, '').toLowerCase();
  // The longest id that fits, so R12 does not claim R120's photo.
  return [...ids].sort((a, b) => b.length - a.length).find((id) => stem === id.toLowerCase() || new RegExp(`^${id.toLowerCase()}[^a-z0-9]`).test(stem)) ?? null;
}

/**
 * What the page's columns should hold, row by row. `groups` is { id: [group] }, shared, and
 * `people` is [{ name, marks: { id: { star, labels } } }], one per person. Returns null when the
 * sheet has none of those columns or they already say it; otherwise, for each column that
 * differs, { col, values } with one value per row under the header.
 */
export function marksForSheet(recipeRows, groups, people) {
  const [head = [], ...rows] = recipeRows ?? [];
  const at = (name) => head.findIndex((h) => String(h).trim().toLowerCase() === name.toLowerCase());
  const id = at('ID');
  if (id < 0) return null;
  const named = [...people].sort((a, b) => a.name.localeCompare(b.name));
  const say = {
    Groups: (id) => (groups[id] ?? []).join(', '),
    'Starred by': (id) => named.filter((p) => p.marks[id]?.star).map((p) => p.name).join(', '),
    'Labels by person': (id) =>
      named
        .filter((p) => p.marks[id]?.labels?.length)
        .map((p) => `${p.name}: ${p.marks[id].labels.join(', ')}`)
        .join('; '),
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

async function main() {
  const token = process.env.GOOGLE_TOKEN;
  const sheet = process.env.RECIPES_SHEET;
  const dry = process.argv.includes('--dry');
  if (!token || !sheet) throw new Error('Set GOOGLE_TOKEN and RECIPES_SHEET.');

  // Errors say where and what status, never the body: Google's error text can quote a cell.
  async function api(method, url, body, raw) {
    const res = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
    if (res.status === 404 && method !== 'POST') return null;
    if (!res.ok) throw new Error(`${method} ${new URL(url).hostname}${new URL(url).pathname.replace(/[^/]{16,}/g, '…')}: ${res.status}`);
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  }
  const put = (path, fields) => api('PATCH', `${FIRESTORE}/${DOCS}/${path}`, { fields });
  const drop = (path) => api('DELETE', `${FIRESTORE}/${DOCS}/${path}`);
  const json = (value) => ({ json: { stringValue: JSON.stringify(value) } });

  const SHEETS = `https://sheets.googleapis.com/v4/spreadsheets/${sheet}`;
  const tabs = await api('GET', `${SHEETS}/values:batchGet?ranges=Recipes&ranges=Books`);
  const [recipeRows, bookRows] = tabs.valueRanges.map((v) => v.values ?? []);
  const shelf = shelfFrom(recipeRows, bookRows);
  const ids = shelf.index.recipes.map((r) => r.id);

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
  const todo = plan(shelf, versions, stateDoc?.fields?.json ? JSON.parse(stateDoc.fields.json.stringValue) : {});
  const indexSize = Buffer.byteLength(JSON.stringify(shelf.index));
  if (indexSize > LIMIT) throw new Error(`The list is ${indexSize} bytes; the most one document holds is ${LIMIT}.`);
  console.log(`sheet: ${ids.length} recipes, ${Object.keys(shelf.index.books).length} books, ${shelf.skipped} rows skipped, ${Object.keys(pictures).length} photos`);

  let failedPhotos = 0;
  if (!dry) {
    for (const id of todo.recipes) await put(`recipe/${id}`, json(shelf.details[id]));
    if (todo.photos.length) {
      const { default: sharp } = await import('sharp');
      for (const id of todo.photos) {
        try {
          const original = await api('GET', `https://www.googleapis.com/drive/v3/files/${pictures[id].id}?alt=media&supportsAllDrives=true`, null, true);
          const upright = sharp(original, { failOn: 'none' }).rotate();
          let big = await upright.clone().resize(1400, 1400, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
          if (big.length > 600_000) big = await upright.clone().resize(1100, 1100, { fit: 'inside' }).jpeg({ quality: 60, mozjpeg: true }).toBuffer();
          const small = await upright.clone().resize(160, 160, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
          await put(`photo/${id}`, { jpeg: { bytesValue: big.toString('base64') } });
          await put(`thumb/${id}`, { jpeg: { bytesValue: small.toString('base64') } });
        } catch {
          // A picture that cannot be read (a format the resizer does not know) is left for next time.
          failedPhotos++;
          delete todo.next.photos[id];
          shelf.index.recipes.find((r) => r.id === id).photo = '';
        }
      }
    }
    if (failedPhotos) todo.next.index = hash(shelf.index);
    if (todo.index || failedPhotos) {
      const synced = new Date().toISOString();
      await put('shelf/index', json({ synced, ...shelf.index }));
      // The front page asks for this small one to learn whether to put up the Recipes sign.
      await put('shelf/info', { synced: { timestampValue: synced }, recipes: { integerValue: String(ids.length) } });
    }
    for (const id of todo.goneRecipes) await drop(`recipe/${id}`);
    for (const id of [...todo.goneRecipes, ...todo.gonePhotos]) {
      await drop(`photo/${id}`);
      await drop(`thumb/${id}`);
    }
    if (todo.index || todo.recipes.length || todo.photos.length || todo.goneRecipes.length || todo.gonePhotos.length) await put('sync/state', json(todo.next));
  }
  console.log(
    `site: list ${todo.index ? 'sent' : 'unchanged'}, ${todo.recipes.length} recipes sent, ${todo.photos.length - failedPhotos} photos sent, ${failedPhotos} photos unreadable, ${todo.goneRecipes.length} recipes removed${dry ? ' (dry run: nothing written)' : ''}`,
  );

  // The other way: what was grouped, starred and labelled on the page, into the sheet's own columns.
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
  const groups = Object.fromEntries((await every('mark')).map(([id, fields]) => [id, strings(fields.groups)]));
  const people = [];
  for (const [uid, fields] of await every('person')) {
    const mine = await every(`person/${uid}/mark`);
    people.push({ name: fields.name?.stringValue || 'Someone', marks: Object.fromEntries(mine.map(([id, m]) => [id, { star: m.star?.booleanValue === true, labels: strings(m.labels) }])) });
  }
  const back = marksForSheet(recipeRows, groups, people);
  if (back && !dry) {
    const data = Object.values(back).map(({ col, values }) => ({ range: `Recipes!${letters(col)}2:${letters(col)}${values.length + 1}`, values: values.map((v) => [v]) }));
    await api('POST', `${SHEETS}/values:batchUpdate`, { valueInputOption: 'RAW', data });
  }
  console.log(`sheet: ${back ? `${Object.keys(back).length} of its organizing columns ${dry ? 'would be' : ''} updated` : 'organizing columns unchanged'}`);
  if (failedPhotos) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href)
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
