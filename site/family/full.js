// The full family tree, for the people on its list: the family page, drawn from the private
// database instead of data.js. See private.js. family.js waits for `data`.
import { onAccount } from '/account.js';
import { forget, fullData, people, savePeople } from './private.js?2';

const $ = (id) => document.getElementById(id);
const say = (text) => {
  $('say').textContent = text;
  $('say').hidden = !text;
};
let give;
/** The tree's data, once someone who may see it has signed in. */
export const data = new Promise((resolve) => (give = resolve));
let given = false;
let list = [];
let turn = 0;
const shares = document.querySelectorAll('.share'); // one on each view, for the tree's owner

onAccount(async (name) => {
  if (given) return location.reload(); // signed out, or in as someone else: nothing of the tree stays
  const mine = ++turn; // someone may sign out, or in as someone else, while this is loading
  forget();
  for (const b of shares) b.hidden = true;
  if (name === null) return say('Sign in at the top of the page to open the full tree.');
  say('Opening the tree…');
  try {
    const [json, emails] = await Promise.all([fullData(), people()]);
    if (mine !== turn) return;
    if (!json) return say(emails ? 'The tree has not been added yet.' : 'This account isn’t on the list yet. Ask Topher to add your email.');
    if (emails) {
      list = emails;
      show();
      for (const b of shares) b.hidden = false;
    }
    given = true;
    say('');
    give(JSON.parse(json));
  } catch {
    if (mine === turn) say('The tree didn’t open. Check your connection and reload the page.');
  }
});

/* ---- Share: who can see it, for the tree's owner ---- */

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
for (const b of shares) {
  b.addEventListener('click', () => {
    $('saved').textContent = '';
    $('people').showModal();
  });
}
$('done').addEventListener('click', () => $('people').close());
$('copy').addEventListener('click', async () => {
  const link = `${location.origin}/family/full`;
  try {
    await navigator.clipboard.writeText(link);
    $('saved').textContent = 'Copied the link.';
  } catch {
    $('saved').textContent = `The link is ${link}`;
  }
});
$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  if (await change((now) => [...new Set([...now, email])], `${email} can open it now.`)) $('email').value = '';
});
