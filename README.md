# Bogabee Apiaries

The website for Bogabee Apiaries: raw, small-batch honey from Manalapan Township, NJ.

## Structure

```
content/            The starting Apiary page and Journal posts (one JSON file per post)
src/                Page templates: layout.mjs (head, nav, footer), pages.mjs, home.mjs, content.mjs, hub.mjs
public/assets/      CSS, JS (site.js, bee.js) and photos, copied as they are
public/hub/         The owner hub's scripts and styles
functions/          Cloudflare Pages Functions: the hub API, uploads, and public pages from the hub's content
server/             Code the Functions share: sign-in, the D1 store, favor requests, the HTML sanitizer
tools/build.mjs     Renders everything into dist/
tests/              npm test (sanitizer, hub API) and npm run test:browser (hub screens)
```

## Build and preview

```
npm run build       # writes dist/
npm run preview     # builds, then serves dist/ on 127.0.0.1:4518
```

Staging is the Cloudflare Pages project `bogabee-site`: it runs `npm run build` and publishes `dist/` for every push. A merge to `main` shows at https://bogabee-site.pages.dev, and other branches get a preview at `<branch>.bogabee-site.pages.dev`. Google Tag Manager loads only on bogabeeapiaries.com, so staging and previews don't count as visits.

## Releases

Production, bogabeeapiaries.com and www, is the Direct Upload Pages project `bogabee-apiaries`. Merging never deploys it. A release does, through the AYR client kit in `ayr/`: it drafts the client note, the owner reads its review page and presses Release, and the kit builds and deploys that draft, checks the live site, tags it and emails Danny. `CLAUDE.md` has the rules, and `node ayr/bin/ayr.ts release doctor` checks the setup.

## Journal posts

Danny writes posts in the hub (below). Once the hub has been opened, D1 holds the Journal and files in `content/journal/` are no longer read, so add posts there only before the hub's first use.

A post file is `content/journal/<slug>.json` with `slug` (same as the file name), `status` (`published` or `draft`), `date` (`2026-10-29`), `title`, `excerpt`, `cover` and `body` (HTML). Each published post gets `/journal/<slug>/`, a card on the Journal page, and a spot on the homepage if it's one of the three newest.

Photos are named without an extension (`sunflower`), from the list in `src/content.mjs`. Each one has `NAME.webp` and a smaller copy in `public/assets/img`.

## Owner hub

Danny edits the Journal and the Apiary page and answers party favor requests at `/hub/`. Orders, events and HubSpot show "Coming soon" until those features ship.

- **Content** lives in D1 (binding `DB`). The tables are created on first use, and the first hub visit copies the posts and page built from `content/` into D1. From then on D1 is the source: `/`, `/apiary/` and `/journal/*` render from it, and fall back to the built pages if D1 is missing or unreachable.
- **Photos** upload to R2 (binding `MEDIA`) and are served from `/media/<key>`. Only real JPEG, PNG, WebP and GIF files under 10 MB are accepted.
- **Sign-in** is Cloudflare Access. Every hub request checks the Access JWT's signature, issuer, audience, expiry and email (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `HUB_EMAILS`). Requests that change things must also come from the site itself. Without these settings the hub answers 503.
- **Saved rich text** goes through `server/sanitize.js`, an allowlist, before it's stored, because public pages render it as is.

Where it runs:

| | Production (`bogabee-apiaries`) | Staging and previews (`bogabee-site`) |
| --- | --- | --- |
| `DB` | D1 `bogabee-hub` | D1 `bogabee-hub-staging` |
| `MEDIA` | R2 `bogabee-media` | R2 `bogabee-media-staging` |

Both projects set `ACCESS_TEAM_DOMAIN` (`ayrsoftware.cloudflareaccess.com`), `ACCESS_AUD` and `HUB_EMAILS`. The Access application "Bogabee owner hub" covers `/hub` and `/api/hub` on both domains and every preview, signs in with an emailed code, and lets in only the `HUB_EMAILS` addresses. A release runs `npm ci` before it builds, and deploys from the repo root so `functions/` ships with `dist/`.

### Party favors

Customers build favors at `/favors/` and send a request to `POST /api/favors/quote`. Danny approves, marks paid or declines it at `/hub/favors/`. There's no payment on the site yet: Danny confirms each order and takes payment himself.

- **Prices** live in `public/assets/js/favors-pricing.js`, shared by the page, the hub and the server. The server recomputes every total and ignores any price the browser sends.
- **Requests** are stored in the D1 table `favor_quotes`, created on first use. One sender can send five an hour, counted by a hash of their IP. A hidden field catches bots.
- **Logos** go to R2 under `favors/`. Only the hub can download them, always as a file, never shown inline.
- **Email to the owner** goes through Resend when `RESEND_API_KEY` and `FAVORS_NOTIFY_TO` are set. Production sends to bogabeeapiaries@gmail.com and everything else to ayrsoftwaredev@gmail.com. Replies go to the customer.

## Colors

The site has no dark version. Every page declares `color-scheme: only light`, in its head and in `brand.css`, so Safari's Adaptive Dark Mode leaves the colors alone. `npm test` fails if a page ships without it.

## The bee

`public/assets/js/bee.js` draws the bee that follows the pointer. It keeps its distance from fast moves and dozes when the visitor stops. The footer has a "Hide the bee" switch, and with reduced motion turned on the bee sits still.

## Links

- Instagram: [@bogabee_apiaries](https://www.instagram.com/bogabee_apiaries/)
