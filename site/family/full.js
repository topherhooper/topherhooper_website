// The full family tree, for the people on its list. See private.js.
import { onAccount } from '/account.js';
import { forget, fullTree, people, savePeople } from './private.js';

const $ = (id) => document.getElementById(id);
const say = (text) => {
  $('say').textContent = text;
  $('say').hidden = !text;
};
let list = [];
let turn = 0;

function close() {
  document.querySelector('iframe')?.remove();
  $('share').hidden = true;
  $('people').hidden = true;
  $('share').setAttribute('aria-expanded', 'false');
  $('list').replaceChildren();
  list = [];
}

onAccount(async (name) => {
  const mine = ++turn; // someone may sign out, or in as someone else, while this is loading
  forget();
  close();
  if (name === null) return say('Sign in at the top of the page to open the full tree.');
  say('Opening the tree…');
  try {
    const [html, emails] = await Promise.all([fullTree(), people()]);
    if (mine !== turn) return;
    if (emails) {
      list = emails;
      show();
      $('share').hidden = false;
    }
    if (!html) return say(emails ? 'The tree has not been added yet.' : 'This account isn’t on the list yet. Ask Topher to add your email.');
    // The tree is a page of its own. The sandbox keeps it apart from this one and its sign-in.
    const frame = document.createElement('iframe');
    frame.title = 'Full family tree';
    frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    frame.srcdoc = html;
    document.querySelector('main').append(frame);
    say('');
  } catch {
    if (mine === turn) say('The tree didn’t open. Check your connection and reload the page.');
  }
});

/* ---- Who can see it: for the tree's owner ---- */

function show() {
  $('list').replaceChildren(
    ...list.map((email) => {
      const li = document.createElement('li');
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${email}`);
      remove.addEventListener('click', () => change((now) => now.filter((e) => e !== email), `${email} can no longer open it.`));
      li.append(email, remove);
      return li;
    }),
  );
}
let busy = false;
async function change(edit, done) {
  if (busy) return false;
  busy = true;
  $('saved').textContent = 'Saving…';
  try {
    // Start from the list as it is now, in case it was changed on another device.
    const now = await people();
    const saved = now && (await savePeople(edit(now)));
    if (!saved) throw new Error('refused');
    list = saved;
    show();
    $('saved').textContent = done;
    return true;
  } catch {
    $('saved').textContent = 'That didn’t save. Try again.';
    return false;
  } finally {
    busy = false;
  }
}
$('share').addEventListener('click', () => {
  $('people').hidden = !$('people').hidden;
  $('share').setAttribute('aria-expanded', String(!$('people').hidden));
});
$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  if (await change((now) => [...new Set([...now, email])], `${email} can open it now.`)) $('email').value = '';
});
