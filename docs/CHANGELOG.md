# Changes

## Build 10 · 15 Dec 2026

### A notebook for each person
- New **Notebook** tab in each person's record, between Health history and Trends. It keeps what the family has learned about that person's health, sorted into sections: Overview, Diagnoses & conditions, Problems & symptoms, Tests & results, Medicines & treatment, Daily care, Warning signs, Questions for the doctor, Other.
- Each note is a topic (e.g. "COPD: what it is") with details, where it came from (e.g. "Learned with Claude") and the date. Lists, numbered steps, small headings and **bold** words are shown as such. Tap a topic to open it; Open all / Close all; search; filter by section.
- **+ Add note** (or **+ Add** inside a section), Edit and Delete, like every other entry. Family codes see and change only their own people's notebooks.
- New Sheet tab **Notebook**: `Entry ID | Person ID | Person | Date | Time | Category | Topic | Details | Source`. Rows an AI adds there show up in the app within about 30 seconds. Category words such as "Diagnoses" or "Red flags" are understood and put in the right section.
- Download the notebook as PDF, Google Doc or Word (family: PDF or Word), or **Copy** it as text for WhatsApp.
- Doctor report: **Add questions from the notebook** copies the Questions section into "Reason for visit and questions"; **Notebook** can be ticked under Include.
- Notebook notes stay out of the Timeline, Recent activity and Trends: they explain the record, they aren't events.
- The AI guide tab and `docs/AI-PROMPT.md` (new section B14) say how an AI adds notebook rows: only when the user asks, shown first, one row per topic.
- Until the server is updated, the Notebook tab says so (with the three steps) instead of accepting notes that the old server would not keep.
- The app's saved copy on phones is renewed (`sw.js` cache `fhr-10`).

## Build 9 · 27 Nov 2026

### The app moves to GitHub Pages
- The app is served from https://reyasuddin.github.io/health/ and installs on the phone (manifest, icons, `sw.js`). It opens at once, even offline.
- `server/Code.gs` gains `doPost`: the installed app sends `{fn, a, t}` as plain text to the Apps Script deployment with "Who has access: Anyone". Only the 21 app functions can be called; everything else answers "Unknown request". A request from the web never counts as the owner without a code.
- Everyone signs in with a code: the owner uses the owner code (shown by `setup`), family members their own. The share message is one link with the server link inside (`#link=`), plus the code.
- The same `index.html` still runs inside Apps Script (google.script.run), so the old script.google.com links keep working.
- The last copy of the records is kept on the phone and shown at once; changes wait in a list on the phone and are sent in order, also after the app was closed or the internet was off. Every change carries its ID, so sending it twice never adds a row twice. Without "Remember this phone" both last only until the browser closes; **Lock this phone** removes them.

### Medicine history and types
- Medicines › new **Type** column: Prescribed, OTC (bought without a prescription), Other. Empty Type falls back to "Prescribed by" (a doctor's name means Prescribed; OTC or Self means OTC).
- Medicines tab: filter by type (with counts); "Taking now" cards show how many times each medicine was taken in all, skips and the last dose; **Medicine history** lists every medicine and course with its dates and dose count, or shows **Doses by date** for 7 days, 30 days, 3 months or all time, with a table of what was taken how many times.
- Tapping a medicine opens its details and every dose logged; Log a dose, Edit, Stop or Restart from there. Medicines with a pattern and dates also show how many doses the pattern planned (labelled as planned, not taken).
- Doctor report: Type column in Medicines and in Medicine doses logged; the summary marks OTC medicines. Excel export and import include Type.
- The AI guide tab and `docs/AI-PROMPT.md` explain Type and say never to put OTC or Self in "Prescribed by".

### Mistakes fixed
1. Editing a stopped medicine that had no Until date, or was stopped today, made it current again. Most imported medicines are stopped and undated, so editing any of them would have put it back on Today's medicines. The form now has an explicit Status (Taking now / Stopped).
2. Editing an old dose of a stopped medicine silently moved the dose to a different medicine, because the list only offered current medicines. Stopped medicines are now listed too.
3. Restart reused the old row and wiped the earlier course's end date. It now stops the old course and adds a new one from today, as the AI rules already required.
4. A double tap on Take or Taken now logged two doses. A second tap on the same medicine within 3 minutes now asks first.
5. Saving many rows at once (imports, more than 12 updates) wrote dates that Sheets had stored as real dates back as long text, which could later be read with day and month swapped. They are now written as YYYY-MM-DD and HH:MM.
6. Every open and every refresh downloaded the full text read from each upload (up to 40,000 characters per document). The app now gets the first 300 characters; the Sheet keeps all of it.
7. A 30-day doctor report listed every stopped medicine that has no dates. Those now appear only in "Everything".
8. The lab form wrote "—" into Flag, which isn't an allowed value. It now leaves Flag empty.
9. One change that Google refused blocked every later change with no way out. "Not saved · Fix" now explains it and offers Try again or Discard.
10. A family login wrote "last used" without a lock, so it could undo a code change saved at the same moment.
11. On phones the status was only a coloured dot; "Offline · N waiting" and "Not saved · Fix" now show in words.
12. "Prescribed by: OTC" and "Self" were shown as if they were doctors, in the app and the report.
13. "Medicine doses logged" in the report grouped by typed name, so the same medicine could appear twice. It now groups by medicine.
14. The start-up error message described the file as "about 1,850 lines"; the footer said Build 8.
15. The tests and a form placeholder used real family names and real Notion page IDs. They now use made-up ones, since the repository is public.

### Simpler daily use
- Sheet & backup: Notion and imports are folded under "More"; a "This phone" section has Install, Lock and Change link.
- The family menu offers Install on this phone.

## Build 8.3 · 4 Nov 2026
Decimal strengths in dose linking (2.5 mg is never 25 mg). Build 8.2: family codes can't point a document at another Drive file; strict dose linking. Build 8.1: doses written by name are linked to the medicine. Build 8: profile photos, Today's medicines by time of day, in-app AI box removed.
