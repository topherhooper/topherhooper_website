# Working in this repo

See `README.md` for what the page is, how sign-in works and how to deploy it. Everything goes
through a PR; merging deploys automatically via `.github/workflows/deploy.yml` (once the
one-time WIF setup in `README.md` is provisioned).

## What the topherhooper.com sites share

Four sites wear one top bar and one look, from three repos:

- **Play** and **Quorum**: `WorldWideWar`, `packages/site/src` (`SiteNav.tsx`, `sites.ts`,
  `styles.css`, `Account.tsx`). This is the original; both apps build from it.
- **Home**: `topherhooper_website`, `site/index.html`. A copy kept by hand.
- **Garden**: `garden`, `app/index.html`. A copy kept by hand.

A change to anything on this list is not finished until all four sites have it and it is live
on each. Topher has had to ask for the other sites to be caught up after a change to one; do
it in the same sitting, without being asked.

- **The site links**: which sites, their names, the few words beside each, order and addresses
  (`sites.ts`). Recipes is listed only for someone carrying the cookie `th_recipes=1`, which
  Home's `site/menu.js` leaves for the people who can open the shelf.
- **The top bar**: one menu on the left (the iris and the name of the site you are on; it
  opens the list of every site) and the signed-in pill on the right, in one row on a phone
  too. Chosen 2026-12-30 because five links across had become crowded; a new site is a new
  line in the menu, not more bar.
- **The signed-in name**: a link to the account page. Play and Quorum serve it at `/account`;
  Home and Garden link to `https://play.topherhooper.com/account`.
- **Sign out**: signs out of every site.
- **The look**: the palette variables, the two fonts, the family iris as the mark.
- **Shared sign-in**: the session cookie, described in WorldWideWar `docs/deployment.md`.

How to make such a change:

1. Make it in `WorldWideWar/packages/site` first, then copy it into the other two files. The
   three repos are sibling folders on Topher's PC.
2. Look at all four at desktop width and at 375px.
3. Say in each PR or commit which other repos carry the same change.
4. Land all three. Merging deploys Play and Quorum via Cloud Build, and Home via GitHub
   Actions (`.github/workflows/deploy.yml`); Garden needs `node scripts/cloud.mjs deploy`.

Differences that are meant: Home's signed-in pill is `.account` where the others use
`.topbar-user`. Home and Garden have no
account page of their own.
