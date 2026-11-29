# Project Payment Tracker — web app

One installable web app for Windows, iOS and Android. Each person's data stays
in **their own Google Drive** (or just on their device). No server to run.

## What it does
- **Projects**: start date, deliverable due date, fee, status (sample received →
  shooting → editing → done editing → draft submitted → done posting).
- **Payment terms**: payment due = start date + term days; a check-in reminder every
  15 days (changeable) until paid, plus due-soon and overdue warnings.
- **Bank statements**: import CSV, Excel or PDF; money-in rows are matched to unpaid
  projects by amount and client name — you confirm each one.
- **Calendar**: month view with your own to-dos. "Add dates to calendar" saves an
  `.ics` for Google Calendar or Outlook on your phone.
- **Revenue & profit**: money received per month minus expenses dated that month.

## Run it locally (to try before hosting)
From this folder:
```
python -m http.server 8000
```
Open `http://localhost:8000`. (A plain file:// open won't work — it must be served.)

## Put it online with GitHub Pages
1. Create a repo and push this folder (the `github-workflow` skill / `gh` can do this).
2. Repo **Settings → Pages → Build and deployment → Deploy from a branch → `main` / root**.
3. Your link is `https://<your-username>.github.io/<repo>/`. Share it; on a phone open it
   once and use **Add to Home Screen** to install.
4. On each new release, bump `CACHE_VERSION` in `service-worker.js` so devices refresh.

## Set up Google Drive sync (about 10 minutes, free)
1. Go to <https://console.cloud.google.com> → create a project (any name).
2. **APIs & Services → Library** → search **Google Drive API** → **Enable**.
3. **APIs & Services → OAuth consent screen** → User type **External** → fill the app name
   and your email → **Save**. Under **Test users**, add the Google addresses of everyone who
   will use it (up to 100 — this avoids Google's verification review).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID** →
   Application type **Web application**. Under **Authorized JavaScript origins** add your
   GitHub Pages origin exactly, e.g. `https://<your-username>.github.io` (origin only, no
   path). For local testing also add `http://localhost:8000`.
5. Copy the **Client ID** and paste it into `config.js`:
   ```js
   window.PT_CONFIG = { googleClientId: "PASTE-IT-HERE.apps.googleusercontent.com" };
   ```
6. Redeploy. Users click **Sign in to sync** (on the Calendar page or the first-run prompt).
   The app only ever touches its own hidden file in their Drive (`drive.appdata` scope) —
   it cannot see their other files.

Leave `googleClientId` empty to ship a device-only version (works offline immediately);
add the key later and redeploy to switch sync on.

## Restrict who can use it (approved accounts only)
The app stays on a sign-in screen until the person signs in with Google **and** their
email is approved. There are two ways to approve people — use either or both.

### Manage who can use it from a Google Sheet (flip access anytime, no redeploy)
1. Make a Google Sheet with a header row: **Email** and **Allowed**. One person per row:
   | Email | Allowed |
   |-------|---------|
   | alice@company.com | Yes |
   | bob@company.com | No |
   (Blank in **Allowed** also counts as approved. To cut someone off, set it to **No** or
   delete the row.)
2. **File → Share → Publish to web** → choose that sheet → format **Comma-separated values
   (.csv)** → **Publish**. Copy the link it gives you.
3. Paste it into `config.js` as `allowlistSheetUrl`:
   ```js
   window.PT_CONFIG = {
     googleClientId: "....apps.googleusercontent.com",
     allowlistSheetUrl: "https://docs.google.com/spreadsheets/d/e/XXXX/pub?output=csv",
     allowedUsers: ["you@company.com"],   // always-approved admins (fallback)
   };
   ```
The app reads the sheet each time someone signs in, so a change takes effect the next time
that person opens it. Keep your own email in `allowedUsers` so you can always get in even if
the sheet is briefly unreachable (access **fails closed** — if the sheet can't be read, only
the `allowedUsers` emails are let in).

### Or just a fixed list in config
Leave `allowlistSheetUrl` empty and list emails in `allowedUsers`. To change access you edit
the file and redeploy. Leave **both** empty to let anyone use the app.

> The Email column of a published sheet is readable by anyone who has that CSV link, so treat
> it as a convenience, not a secret. The hard enforcement is Google's Test users list below.

**Make it enforceable, not just cosmetic.** A web app's files can be read by a determined
user, so the list in `config.js` alone is a deterrent. The real lock is Google's own
**Test users** list: in the OAuth consent screen (step 3 above) add exactly the same people
as test users and keep the app in "Testing". Google then refuses to sign anyone else in at
all, so they never get a token and the app's data and sync stay closed to them. Keep the two
lists in step: `allowedUsers` controls the in-app message, Google's test-users list does the
actual enforcement.

## Hiding the source (optional)
Users receive the hosted app, not editable files, which is the agreed level of protection.
To also make the JavaScript harder to read, minify before deploying, e.g.:
```
npx esbuild app.js logic.js statements.js drive.js --minify --outdir=dist --bundle=false
```
and deploy the minified copies. A web app's JavaScript can never be fully hidden.

## Limits (honest)
- A web app can't reliably push reminders when closed, especially on iOS — use
  "Add dates to calendar" so your phone's calendar notifies you.
- Phone and computer stay in sync through your Drive; editing on two devices at the exact
  same moment can overwrite (fine for one person's own use).
- Scanned image-only PDFs can't be read — export CSV or Excel from your bank instead.
