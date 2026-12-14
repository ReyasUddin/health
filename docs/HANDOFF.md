# Handoff: how Family Health Record works (Build 10)

For whoever changes the code next (a person, Claude, ChatGPT). Private details (the Sheet's ID, people, links, codes) are deliberately not in this public repository; they live in the owner's Google account and private notes.

## 1. Parts

```
Phone or browser
  index.html (GitHub Pages, installed with manifest + sw.js)      or the same file inside Apps Script (doGet)
        │ fetch POST text/plain {fn, a, t}                              │ google.script.run (token as last argument)
        ▼                                                               ▼
Apps Script project bound to the Google Sheet: server/Code.gs (runs as the owner)
  ├─ SpreadsheetApp ── the Google Sheet (database, one tab per kind of record)
  ├─ DriveApp + Drive advanced service ── Drive folder "Family Health Record" (Documents, Photos, Exports, Backups, Temp)
  ├─ DocumentApp / MailApp / UrlFetchApp ── reports, emails, xlsx export, Notion import
  └─ PropertiesService / CacheService ── settings, codes, signing secret, login counter, photo cache
```

- **Two deployments of the same script.** "Only myself" (the owner's Google sign-in, google.script.run) and "Anyone" (used by the installed app and family). Each Code.gs update needs **New version** on both.
- **Auth.** `api_login(code)` returns a signed token `id.expiry.HMAC` (90 days with "Remember this phone", else 1 day). The owner code maps to the owner entry. `auth_()` accepts the owner's Google session (only outside `doPost`) or a valid token. Family tokens see and change only their `pids` (`checkWrite_`, `rowOwners_`, `allows_`). 20 wrong codes in 15 minutes block all tries.
- **doPost** dispatches only the functions in `remoteFns_()` with a fixed argument count; `REMOTE_` makes `isOwner_()` false for the whole request.

## 2. Data model (Sheet tabs)
Headers are matched by text, so columns can be in any order, but never rename them. Every entry tab starts `Entry ID | Person ID | Person | Date | Time`.

| Tab | Columns after the IDs |
|---|---|
| People | Name, Relation, Sex, Date of birth, Blood group, Height, Phone, Allergies, Long-term conditions, Emergency contact, Regular doctor, Notes, Color, Example, Photo (keep), Picture (cell image) |
| Medicines | Medicine, Strength, Form, Morning, Noon, Night, Other schedule, Food, Started, Until, For, Prescribed by, Status, Notes, **Type** (Build 9) |
| Medicine log | Medicine ID, Medicine, Status, Notes |
| Symptoms, Vitals, Exercise, Doctor visits, Lab tests, Conditions, Vaccinations, History, Notes | see `ENTRY_TABS` in Code.gs |
| Notebook (Build 10, entry type `learn`) | Category, Topic, Details, Source. Category is one of `NOTEBOOK_CATS`; Details is wrapped and 520 px wide (`wide` in `ENTRY_TABS`) |
| Documents | Title, Kind, File link, Notes, Status, Text in file, File ID, File type, Size, Added by (all keep), Preview (cell image) |
| AI guide | written by `guideLines_()` whenever `TABS_VERSION` changes or setup runs |
| Notion import | work list for `api_notionImport` |

- **keep** columns are written only by the server (uploads, photos, Notion import); app writes never change them on existing rows and family writes never set them.
- **extra** columns (Preview, Picture) hold cell images and are never overwritten by row writes.
- `readAll_()` fills missing IDs, matches people by ID, name or relation alias (Ammu = Mother…), links Medicine log rows without an ID by exact name or name + strength (`matchMed_`, `medTokens_`), and lists unreadable rows in `review`.
- `upsertRows_()` matches by ID; `plainRow_()` keeps dates in text columns as text when rows are rewritten.

## 3. The app (dev/src/Index.src.html → index.html)
- No framework. `Store.docs` holds profiles (`p_<id>`) and monthly logs (`l_<pid>_<YYYY-MM>`); `render()` rebuilds the screen.
- `run(fn, …)` uses google.script.run inside Apps Script, otherwise `post()` to the saved `/exec` link (`localStorage fhr.api`).
- `boot()`: shows the connect screen if there is no link or token; otherwise shows the cached copy (`fhr.cache`), then `load()`.
- `Remote` is the save queue (`fhr.queue`): `push` → `pump` sends in order; network errors wait and retry (20 s, and on the `online` event); other errors stop at "Not saved · Fix". `replayQueue()` applies waiting changes on top of fresh server data.
- `keep()` chooses localStorage (remembered phone, or the owner's Google session) or sessionStorage. `signOut()` clears token, cache, queue and photos.
- Medicines: `medType()` (Type, or inferred from Prescribed by), `medStats()` (logged doses per medicine ID, or per typed name), `plannedDoses()`, `medsHTML()` / `medHistoryHTML()` / `openMedDetail()`, `restartMed()`, `quickTaken()` with the 3-minute double-tap guard.
- Notebook (Build 10): `notebookOf(pid)` (type `learn`, oldest first) vs `logOf(pid)` (everything else, used by Overview, Timeline, Trends). `NB_CATS` lists the sections in display order; `nbCat()` maps a Category cell to a section (aliases such as "Diagnoses" or "Red flags"), unknown words go to Other. `nbText()` turns Details into safe HTML (escaped first; `•`/`-` lists, `1.` steps, short `…:` lines and `#` lines as headings, `**bold**`); `nbPlain()` is the text version for exports. Open/closed topics live in `UI.nbState` (a capture `toggle` listener). Exports send `sections[].items` (`{h, text, meta}`), which `buildReportDoc_` prints as heading, paragraphs and a grey source line. `nbReady()` is false when the server's build is below 10: the tab then shows the update steps and nothing of type `learn` is sent (an older server would silently drop it).
- **Rule:** no `//` or `/*` inside `<script>` blocks (Apps Script has cut pages there). Use `SL` for slashes. `dev/tools/build_index.py` refuses to build otherwise. Comments belong in this file instead.

## 4. Build and test
```
cd dev
npm install && npx playwright install chromium
npm run build        # dev/src → ../index.html
npm test             # gastest (24 owner flows), familytest (32 family and security steps), githubtest (installed app)
```
Two steps depend on the time of day: the demo person gets doses at fixed times today, and a dose logged for later today counts as "just taken" by the double-tap guard. If "Take marks the right time of day" (owner) or "Taken now twice" (installed app) fails, run that suite again with another clock, e.g. `TZ=UTC npm run test:owner`.
`test/gasmock.js` is a strict in-memory mock of the Apps Script services (unknown methods throw). It is not Google: real text reading, cell images, phone cameras, email and the Notion API are only tested against the mock.

## 5. Decisions
| Decision | Why | Trade-off |
|---|---|---|
| Google Sheet as the database | Any AI with Sheets access can add rows; the owner owns the data | Last write wins; about 30 s until changes show |
| App on GitHub Pages, server in Apps Script | Opens at once, installable, works offline; Apps Script pages are slow to start and break with several Google accounts | One more place to update; a code is needed even for the owner |
| Public repository without data | GitHub Pages is free for public repositories | Docs must never contain names, links or codes |
| Copy of records on the phone | Speed and offline use | Lock the phone to remove it; not kept without "Remember this phone" |
| Medicine Type as its own column, inferred when empty | Prescribed/OTC was being written into "Prescribed by" | Old rows show an inferred Type until edited or filled in |
| Dose counts only from the Medicine log | A count must be a record, not a guess | Planned doses are shown separately and labelled |
| Restart adds a new course | Keeps each course's dates for the doctor | More rows on the Medicines tab |
| Notebook as its own tab (not the Notes tab) | Notes are dated record-keeping; the notebook is knowledge sorted by topic, and AIs need one clear place to write it | One more tab; an old server ignores it, so the app waits for Build 10 |

## 6. Known limits
- Excel import adds rows without IDs again each time a file is imported.
- Two changes to the same row at the same moment: the last one wins.
- Handwriting and photos of screens read poorly.
- Uploads need internet (they are not queued).
- The 3-minute double-tap guard in `quickTaken()` also counts a dose dated later today as just taken (it compares the time difference without checking its sign).
- The planned-dose figure assumes every slot in the pattern was meant every day from Started to Until (or today).
