# Bogabee Apiaries

`npm run build` renders `src/` and `content/` with `public/` into `dist/`.
The `bogabee-site` Pages project builds every push to `main` at
[staging](https://bogabee-site.pages.dev). Only a release to the Direct Upload
project `bogabee-apiaries` updates [production](https://bogabeeapiaries.com)
and www.

## Client notes and releases

Merging stops at staging, including `pr-review-merge`. If a change affects
how staff work, the `heads-up` notice must go out first. Wait until its date
to merge. If `ayr/client.json` names a `stagingProject`, update staging after each
merge, release draft and release undo, from main's latest commit: `secrets run <release.secrets> -- node ayr/bin/ayr.ts staging deploy`.
Leave `PATCH_NOTES.md` and generated history to the release.
A file in `changes/` is optional and queues for the next release.

Use `client-release` on a devbox with `ayr/client.json`. The owner must read
the review page for this exact draft. Their button press runs the release.
Never press the buttons or call `api/release` yourself. Run the release
command through `secrets run` only after the owner approves sending that
draft in this thread. Pass the approved commit. A replacement needs fresh
approval. Never deploy production or email the client manually.

Write for the business owner on a phone. Explain what visitors can do and
link the specific page. Omit jargon, names, sales copy and security details.
Report only what happened. Claim a check only if you ran it. A serious fault
needs its own message. Pictures and recordings belong only in email. `node ayr/bin/ayr.ts check`
validates change files. `ayr/.gitignore` keeps `ayr/package-lock.json` and `ayr/node_modules/` out of the repo.
