// One sign-in for every topherhooper.com site. Signing in here opens Google's pop-up on
// the page it is on, then asks the shared server (World Wide War's, reached through the
// /api/session rewrite in firebase.json) for a session cookie that covers the whole
// domain, so play.topherhooper.com is signed in too. `th_session` is the readable half
// of that cookie: 1 means signed in, so a visitor who never signed in costs no request.
// Details: World Wide War docs/deployment.md, "Shared sign-in".
//
// A page that uses this has an empty <div class="account" id="account"> in its top bar.
const PLAY = 'https://play.topherhooper.com';
const SDK = 'https://www.gstatic.com/firebasejs/12.9.0';
// Public identifiers, the same ones the game ships in its own bundle.
export const CONFIG = {
  apiKey: 'AIzaSyDsG81Moo9f3vgnYiWfdZDHT7QrBFuL0Sc',
  authDomain: 'play.topherhooper.com',
  projectId: 'fluted-citizen-269819',
};
const box = document.getElementById('account');
const fallback = PLAY + '/signin?return=' + encodeURIComponent(location.origin + location.pathname);

// Loaded up front, not on click: a pop-up opened after an await is a blocked pop-up.
const sdk = Promise.all([
  import(SDK + '/firebase-app.js'),
  import(SDK + '/firebase-auth.js'),
]).then(([app, auth]) => ({
  auth,
  handle: auth.initializeAuth(app.initializeApp(CONFIG), {
    // The cookie is the session. This page keeps no sign-in of its own.
    persistence: auth.inMemoryPersistence,
    popupRedirectResolver: auth.browserPopupRedirectResolver,
  }),
}));
let ready = null;
sdk.then(
  (loaded) => (ready = loaded),
  () => {}, // SDK blocked or offline: "Sign in" stays a plain link to the fallback page
);

// Other scripts on the page can follow who is signed in: `listen` is called with a name or null,
// at once if that is already known and again whenever it changes.
let current;
const listeners = [];
export function onAccount(listen) {
  listeners.push(listen);
  if (current !== undefined) listen(current);
}
function tell(name) {
  current = name;
  for (const listen of listeners) listen(name);
}

function el(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function signedOut(message) {
  const link = el('a', 'Sign in');
  link.href = fallback;
  link.addEventListener('click', (event) => {
    if (ready === null) return; // follow the link
    event.preventDefault();
    void signIn();
  });
  box.replaceChildren(...(message ? [el('span', message)] : []), link);
  tell(null);
}

function signedIn(name) {
  const out = el('a', 'Sign out');
  out.href = '#';
  out.addEventListener('click', (event) => {
    event.preventDefault();
    fetch('/api/session', { method: 'DELETE' }).then(() => signedOut(), () => signedOut());
  });
  const who = el('a', name);
  who.className = 'account-name';
  who.href = PLAY + '/account';
  who.title = 'Your account';
  box.replaceChildren(who, out);
  tell(name);
}

async function signIn() {
  const { auth, handle } = ready;
  try {
    const result = await auth.signInWithPopup(handle, new auth.GoogleAuthProvider());
    const idToken = await result.user.getIdToken();
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!res.ok) throw new Error('session ' + res.status);
    signedIn(result.user.displayName || result.user.email || 'you');
  } catch (err) {
    const code = (err && err.code) || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      // Google's settings do not list this origin yet (World Wide War
      // docs/deployment.md, "Sign-in origins"): the full-page sign-in on play. still works.
      code === 'auth/unauthorized-domain' ||
      code.startsWith('auth/requests-from-referer') ||
      code.startsWith('auth/permission-denied') // Google's newer wording for the line above
    ) {
      location.assign(fallback); // phones, pop-up blockers, missing origins: a full-page sign-in
    } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      signedOut();
    } else {
      signedOut('Sign-in failed, try again.');
    }
  }
}

const hinted = document.cookie.split(';').some((c) => c.trim() === 'th_session=1');
if (!hinted) {
  signedOut();
} else {
  fetch('/api/session/me')
    .then((res) => (res.ok ? res.json() : null))
    .then((me) => (me && me.name ? signedIn(me.name) : signedOut()))
    .catch(() => signedOut());
}
