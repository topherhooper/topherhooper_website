// The full family tree, for the people on its list: the family page, drawn from the private
// database instead of data.js. See private.js. family.js waits for `data`.
import { onAccount } from '/account.js';
import { endInvite, forget, fullData, invite, join, joined, newInvite, people, savePeople, unjoin } from './private.js?3';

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
let came = []; // the people who came by the invite link
let code = null; // the invite link's code, while one is on
let looked = false; // whether the link's state has been fetched since the Share screen opened

// An invite link carries a code. It is taken out of the address at once, so it is not passed on by
// accident in a screenshot or a copied address, and kept for this tab in case signing in leaves the page.
const HELD = 'family-invite';
let invited = new URLSearchParams(location.search).get('invite');
try {
  if (invited) sessionStorage.setItem(HELD, invited);
  else invited = sessionStorage.getItem(HELD);
} catch {
  // no storage: the code lasts as long as the page
}
if (location.search) history.replaceState(null, '', location.pathname + location.hash);
let turn = 0;
const shares = document.querySelectorAll('.share'); // one on each view, for the tree's owner

onAccount(async (name) => {
  if (given) return location.reload(); // signed out, or in as someone else: nothing of the tree stays
  const mine = ++turn; // someone may sign out, or in as someone else, while this is loading
  forget();
  for (const b of shares) b.hidden = true;
  if (name === null) return say(invited ? 'You’re invited to the family tree. Sign in with Google at the top of the page to open it.' : 'Sign in at the top of the page to open the full tree.');
  say('Opening the tree…');
  try {
    let [json, emails] = await Promise.all([fullData(), people()]);
    if (mine !== turn) return;
    if (!json && !emails && invited) {
      // Not on the list, and holding an invite: the code lets them add themselves.
      if (!(await join(invited))) return mine === turn && say('This invite link has been turned off. Ask for a new one.');
      json = await fullData();
      if (mine !== turn) return;
    }
    if (!json) return say(emails ? 'The tree has not been added yet.' : 'This account isn’t on the list yet. Ask Topher to add your email.');
    if (emails) {
      list = emails;
      show();
      for (const b of shares) b.hidden = false;
    }
    given = true;
    try {
      sessionStorage.removeItem(HELD);
    } catch {
      // nothing was kept
    }
    say('');
    give(JSON.parse(json));
  } catch {
    if (mine === turn) say('The tree didn’t open. Check your connection and reload the page.');
  }
});

/* ---- Share: who can see it, for the tree's owner ---- */

function show() {
  const row = (email, how, remove) => {
    const li = document.createElement('li');
    const who = document.createElement('span');
    who.textContent = email;
    if (how) who.appendChild(Object.assign(document.createElement('small'), { textContent: how }));
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Remove';
    b.setAttribute('aria-label', `Remove ${email}`);
    b.addEventListener('click', remove);
    li.append(who, b);
    return li;
  };
  $('list').replaceChildren(
    ...list.map((email) => row(email, '', () => change((now) => now.filter((e) => e !== email), `${email} can no longer open it.`))),
    ...came.filter((email) => !list.includes(email)).map((email) => row(email, 'came by the invite link', () => leave(email))),
  );
  $('invite-say').textContent = !looked
    ? 'Checking the invite link…'
    : code
    ? 'The invite link is on. Anyone who has it can open the tree after they sign in with Google, so send it only to family.'
    : 'Make a link to send to family. Anyone who has it can open the tree after they sign in with Google.';
  $('invite-make').hidden = !looked || !!code;
  $('invite-send').hidden = !code || !navigator.share;
  $('invite-copy').hidden = $('invite-off').hidden = !code;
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
  b.addEventListener('click', async () => {
    $('saved').textContent = '';
    looked = false;
    code = null;
    show();
    $('people').showModal();
    // The link and who came by it are fetched when the owner looks, so they are current.
    try {
      const [now, who] = await Promise.all([invite(), joined()]);
      code = now;
      came = who ?? [];
      looked = true;
      show();
    } catch {
      $('saved').textContent = 'The invite link didn’t load. Close this and try again.';
    }
  });
}

/* ---- The invite link ---- */

const link = () => `${location.origin}/family/full?invite=${code}`;
/** One change to the link or to who came by it, with the same Saving and failure words as the list. */
async function act(work, done) {
  if (busy) return;
  busy = true;
  $('saved').textContent = 'Saving…';
  try {
    if ((await work()) === false) throw new Error('refused');
    show();
    $('saved').textContent = done();
  } catch {
    $('saved').textContent = 'That didn’t save. Try again.';
  } finally {
    busy = false;
  }
}
const copy = async (text, done) => {
  try {
    await navigator.clipboard.writeText(text);
    $('saved').textContent = done;
  } catch {
    $('saved').textContent = `The link is ${text}`;
  }
};
$('invite-make').addEventListener('click', () =>
  act(
    async () => !!(code = await newInvite()),
    () => 'The invite link is ready to send.',
  ),
);
$('invite-off').addEventListener('click', () =>
  act(
    async () => (await endInvite()) && ((code = null), true),
    () => 'The invite link is off. People who already came by it can still open the tree.',
  ),
);
$('invite-copy').addEventListener('click', () => copy(link(), 'Copied the invite link.'));
$('invite-send').addEventListener('click', async () => {
  try {
    await navigator.share({ title: 'Our family tree', text: 'Our family tree. Sign in with Google to open it.', url: link() });
  } catch {
    // closed without sending
  }
});
const leave = (email) =>
  act(
    async () => (await unjoin(email)) && ((came = came.filter((e) => e !== email)), true),
    () => `${email} can no longer open it.${code ? ' The invite link would let them back in, so turn it off if they still have it.' : ''}`,
  );
$('done').addEventListener('click', () => $('people').close());
$('copy').addEventListener('click', () => copy(`${location.origin}/family/full`, 'Copied the link.'));
$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('email').value.trim().toLowerCase();
  if (await change((now) => [...new Set([...now, email])], `${email} can open it now.`)) $('email').value = '';
});
