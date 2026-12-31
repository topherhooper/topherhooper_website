// The top bar's one menu, on every page of this site: it closes on a tap elsewhere or on
// Escape, and it lists Recipes only for the people who can open the shelf.
//
// The shelf is for our house, so nobody else is shown the way in. Whether this visitor may
// open it is asked of the shelf's own database (store.mayOpen), and the answer is left in the
// cookie `th_recipes` across topherhooper.com so that Play, Quorum and the garden can list
// Recipes too without asking. The cookie only decides whether a link shows; the shelf itself
// checks who is asking. 1 is kept a year, 0 a day (so someone newly added waits a day at
// most), and signing out clears it. The front page also has a Recipes sign, put up and taken
// down by the same answer.
import { onAccount } from '/account.js';

const menu = document.querySelector('.site-menu');
const link = menu.querySelector('[data-site="recipes"]');
const sign = document.getElementById('recipes-sign');

const shut = (event) => {
  if (!menu.open) return;
  if (event.type === 'keydown' ? event.key === 'Escape' : !menu.contains(event.target)) menu.open = false;
};
document.addEventListener('pointerdown', shut);
document.addEventListener('keydown', shut);

const HINT = 'th_recipes';
const hint = () =>
  document.cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(HINT + '='))
    ?.slice(HINT.length + 1);
function leave(value, seconds) {
  const wide = /(^|\.)topherhooper\.com$/.test(location.hostname) ? '; domain=topherhooper.com; secure' : '';
  document.cookie = `${HINT}=${value}; path=/; max-age=${seconds}; samesite=lax${wide}`;
}
function show(may) {
  link.hidden = !may;
  if (!sign) return;
  sign.hidden = !may;
  sign.parentElement.classList.toggle('has-recipes', may);
}

onAccount(async (name) => {
  if (!name) {
    leave('', 0);
    show(false);
    return;
  }
  const said = hint();
  show(said === '1');
  // Ask again where the answer matters most (the front page's sign, the shelf itself) or
  // where nothing has been left yet.
  if (said !== undefined && !sign && link.getAttribute('aria-current') !== 'page') return;
  const store = await import('/recipes/store.js');
  if (link.getAttribute('aria-current') !== 'page') store.forget(); // the shelf's own page does this itself
  const may = await store.mayOpen().catch(() => false);
  leave(may ? '1' : '0', may ? 31536000 : 86400);
  show(may);
});
