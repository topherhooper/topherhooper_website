# topherhooper.com

The front page for the domain: one static page that links to each project. No build and no
server of its own. It lives in `site/` and is served by Firebase Hosting as the site
`topherhooper-home` in the Google Cloud project `fluted-citizen-269819`, the same project as
World Wide War (play.topherhooper.com).

Until January 2025 this repo held a GPT-4 chatbot (React + FastAPI on Cloud Run). That code
was retired in November 2026 and is still in git history before the commit that removed it.

## Sign-in

The page shows "Sign in" or "Signed in as …" at the top right. Sign in opens Google's pop-up
right here, then asks World Wide War's server for a session cookie that covers all of
topherhooper.com, so play.topherhooper.com is signed in too; Sign out clears it everywhere.
`firebase.json` rewrites `/api/session` to that server. The Firebase SDK loads from Google's
CDN, so there is still no build. Where a pop-up cannot open (some phones, pop-up blockers) the
link falls back to a plain sign-in page at `play.topherhooper.com/signin`, as it does when Google's
settings do not list `topherhooper.com` yet. How it works, and
the Google settings that have to list `topherhooper.com`, are in World Wide War's
`docs/deployment.md`, "Shared sign-in" and "Sign-in origins".

`site/account.js` is that sign-in, shared by the front page and the family page.

## Look

The page is one drawn garden: sky, lawn, tall irises, and a flower bed along the bottom. Each
project is a sign staked in the bed, with its own drawing. Everything is inline SVG in
`site/index.html`; there are no image files. The top bar's styles are in
`site/style/topbar.css`. The colours come from "Field notes", the shared palette for topherhooper.com sites (`site/style/field-notes.css`), which was worked out from
Topher's photos. The photos are reference, not content: the page does not show them.

Copy is short and in Topher's voice, first person. It does not explain how things work.

## Family tree

`site/family/` is the family tree at topherhooper.com/family. Its data is `site/family/data.js`,
which is generated elsewhere and copied in: don't edit it by hand.

`family.js` stands the nine trees on the lawn and opens one when it is tapped; `paint.js` holds the
watercolor brushes. Every shape is seeded, so a tree looks the same on every visit. The address
after `#` is a tree or a person, so either can be linked to.

This repo is public, so the rule is about the files, not only the page. Nobody living and nobody
born after 1900 is in them, and nothing says how the family lines join to anyone today: each line
starts at its own youngest person. The same goes for comments, commit messages and pull requests.

### The full tree, for relatives

`/family/full` opens the whole tree, living people included, for people on a list. None of it is in
this repo. It is the same page as `/family`, drawn by the same `family.js`, but its data comes from a
private Firestore database named `family` instead of `data.js`: one JSON document in the same shape,
which may add `JOIN`, a tree that joins the others. The database is in the same Google Cloud project
as sign-in, and `firestore.rules` gives it only to a signed-in, verified email that is on the list. The owner of the tree edits the list on that page, under Share.

The owner can also turn on an invite link there. The link carries a long random code, kept in the
database where only the owner can read it. Someone who opens the link and signs in adds themselves
under their own email, which the rules allow only with the code that is on at that moment. They stay
until the owner removes them; turning the link off stops new people only. A change to
`firestore.rules` is live only after `node scripts/family.mjs rules`.

Beside the trees, the full tree has four more pages, reached from a row of links under the top bar:
Stories, Moves (why each family moved), Map (where everyone was in a chosen year) and Lifetimes.
`site/family/more.js` draws them from the same private data. They are addresses on the same page
(`/family/full#stories`), so they sit behind the same sign-in and add nothing public. The map's land
is `site/family/land.js`, made by `scripts/family-land.mjs`; how to run it is at the top of that file.

`site/family/private.js` makes the page's few calls to the database, with no Firebase database SDK.
`scripts/family.mjs` does the rest from a computer signed in to `gcloud`: `create`, `rules` and
`owner <email>` once, then `tree <file>` each time the tree changes. Keep that file outside this repo.
Until that is set up, nobody is on the list and the page shows no way in.

`node --test scripts` checks the rules against the Firestore emulator when one is running; see
`scripts/rules.test.mjs`.

## Recipes

`site/recipes/` is the recipe shelf at topherhooper.com/recipes: the contents by book on the left
with filters above them (course, time, how many it feeds, what it is made with, labels), and the
recipe beside it. It is for our house, and it is a shelf each: a recipe belongs to the person who
added it, and nobody else can open it, not even someone else on the list. The recipes are typed up
from cookbooks their owner has, so none of them is in this repo and one person's are not handed
to another. The way in shows only for
someone who can open the shelf: a Recipes sign on the front page and a Recipes line in the top
bar's menu, both decided by `site/menu.js`, which also leaves the cookie `th_recipes=1` so the
other topherhooper.com sites can list it.

Nothing is cooked or written on the page. A recipe is added by showing Claude a photo of the page
of the book, which types it into the **Recipes** Google Sheet; that sheet is the one place a recipe
is written or changed. Each recipe on the shelf has a "Cook this with Claude" button that opens a
chat with the ask filled in, and the cooking (the recipe card, timers, alarms) happens there.

How the sheet reaches the page:

- `scripts/recipes-sync.mjs` runs twice an hour from Google Cloud, as the same service account
  that deploys the site: `node scripts/recipes.mjs timer <the sheet's id>` sets up a Cloud
  Scheduler job that starts a small Cloud Build of this repo's `main` (`timer off` stops it).
  `.github/workflows/recipes.yml` runs the same script and can be started by hand; its own
  timer is left on as a spare, but GitHub fired it once in its first six hours. It reads the sheet's Recipes and Books tabs, and
  writes a private Firestore database named `recipes`: for each person, one document for their
  list and one per recipe for its ingredients and steps. A row goes to the shelf of the email
  in its **Added by** column, and a row that names no one goes nowhere. It sends only what
  changed.
- A photo is an image in the Drive folder **Recipe photos** whose name starts with the recipe's
  id (`R012.jpg`). The sync shrinks it and stores it, with a small one for the list.
- The page's one kind of writing is how a person organizes their own recipes: stars, groups and
  labels. The sync copies them back into three columns of the sheet (Groups, Starred, Labels) so
  Claude can see them when it plans a meal.
- `firestore.recipes.rules` gives a shelf only to the signed-in, verified email it is kept
  under, and only while that email is on the list.
  `site/recipes/store.js` makes the page's calls to it; `site/recipes/shelf.js` is the filtering
  and reading, with no page in it.

The workflow's logs are public. The sync prints counts and nothing from the sheet; keep it so.

Setting it up, once, from a computer signed in to `gcloud`:

```sh
node scripts/recipes.mjs setup <email> <email>   # who may open the shelf
```

That makes the database, publishes the rules, turns on the Sheets and Drive APIs, and lets the
service account write to this one database. Then share the sheet (as an editor) and the photos
folder (as a viewer) with the service account it names, and turn the sync on by telling it the
sheet: `gh variable set RECIPES_SHEET --body <the sheet's id>`. Until that variable is set the
workflow does nothing. Afterwards: `rules` after a change to the rules, `people <email>...` to
change who may open it, `status` to see what is there.

GitHub stops a timed workflow after 60 days without a commit to the repo. If recipes stop
arriving, open **Actions → Recipes** and run it by hand, which also turns the timer back on.

`node --test scripts/recipes.test.mjs` checks the filters and what the sync makes of a sheet.
`scripts/recipes-rules.test.mjs` checks who can read and write what, against the Firestore
emulator; how to run it is at the top of that file.

## Adding a project

Add one `<li>` card to the `signs` list in `site/index.html`, with a small SVG drawing of its own. Serve `site/` (for example
`python3 -m http.server -d site`) and open it to check: the stylesheet and photos use
root paths, so opening the file directly shows the page unstyled. Keep anything personal off
this page: it is public.

## Deploying

Pushes to `main` that touch `site/**`, `firebase.json`, `.firebaserc`, or
`.github/workflows/deploy.yml` deploy automatically through GitHub Actions (`Deploy` workflow,
keyless Workload Identity Federation, no stored secrets). You can also trigger it manually from
**Actions → Deploy → Run workflow** or with `gh workflow run deploy.yml`.

Manual fallback from a laptop:

```sh
npx firebase-tools login                       # once per computer
npx firebase-tools deploy --only hosting:topherhooper-home
```

### One-time auto-deploy setup (Workload Identity Federation)

Reuses the existing `github-pool` Workload Identity Pool in `fluted-citizen-269819` (alongside
the `github-provider` for `razzle-dazzle` and `worldwidewar` for `WorldWideWar` — do not edit
those sibling providers). Run once in bash:

```bash
PROJECT=fluted-citizen-269819
REPO=topherhooper/topherhooper_website
POOL=github-pool
PROVIDER=topherhooper-website
SA_NAME=gha-home-deploy
SA=${SA_NAME}@${PROJECT}.iam.gserviceaccount.com
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')

gcloud iam service-accounts create "$SA_NAME" \
  --display-name="GitHub Actions deploy (topherhooper.com)" --project "$PROJECT"

gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:${SA}" --role="roles/firebasehosting.admin" --condition=None
gcloud projects add-iam-policy-binding "$PROJECT" \
  --member="serviceAccount:${SA}" --role="roles/run.viewer" --condition=None

gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
  --project="$PROJECT" --location=global --workload-identity-pool="$POOL" \
  --display-name="topherhooper_website" \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_owner=assertion.repository_owner" \
  --attribute-condition="assertion.repository == '${REPO}'"

gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --project="$PROJECT" --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${REPO}"

gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo "$REPO" \
  --body "projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}"
gh variable set GCP_DEPLOY_SERVICE_ACCOUNT --repo "$REPO" --body "$SA"
```

## One-time hosting setup (already done once it's live)

```sh
# Create the Hosting site
npx firebase-tools hosting:sites:create topherhooper-home --project fluted-citizen-269819
# Then, in the Firebase console, Hosting > topherhooper-home > Add custom domain:
# topherhooper.com, and www.topherhooper.com redirecting to it. Add the records it shows
# to the Cloud DNS zone `topherhooper-com` (see World Wide War docs/deployment.md, DNS).
```
