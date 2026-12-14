# Family Health Record

A health record for each person in the family: medicines (with the history of every dose taken, and whether each medicine was prescribed or bought over the counter), symptoms, readings, exercise, doctor visits, lab results, conditions, vaccinations, documents and notes, plus a **notebook** for each person: what the family has learned about their health, sorted by topic. Doctor reports as PDF, Word, Google Doc or Excel.

**Open the app:** https://reyasuddin.github.io/health/

The app is installed on the phone from that page (Chrome ⋮ › Install app, or Safari Share › Add to Home Screen). It opens at once, even without internet, and saves to your own Google Sheet through your private Apps Script link with a code typed once.

**This repository holds the app and its documents only.** It contains no health data, no link and no code. The records, uploaded files and family codes stay in your Google Sheet, your Google Drive and your Apps Script project.

## What is where

| Path | What it is |
|---|---|
| `index.html` | The app. GitHub Pages serves it; it is also pasted into Apps Script as the HTML file **Index** so the old script.google.com link keeps working. |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | What makes it installable and open offline. |
| `server/Code.gs` | The server, pasted into Apps Script (Extensions › Apps Script in the Google Sheet). |
| `docs/SETUP.md` | Step by step: update the server, connect a phone, share with family, update later. |
| `docs/AI-PROMPT.md` | The one instruction file for ChatGPT, Claude, Gemini or any AI that adds rows to the Sheet. |
| `docs/HANDOFF.md` | How it works inside, for whoever changes the code next. |
| `docs/CHANGELOG.md` | What changed in each build. |
| `dev/` | Source, build step and the three test suites. See `dev/README.md`. |

## Privacy

- The Sheet's sharing stays **Restricted**. AIs reach it through the owner's connected Google account.
- The server answers only with a valid code: the owner's code sees everyone, a family code sees only the people it was made for.
- On the phone the app keeps a copy of the records it may show, so it opens without internet. **Lock this phone** removes it. Without "Remember this phone" the copy lasts only until the browser closes.

Build 10 · 15 Dec 2026. Not a medical device: it keeps what you and your family write down and doesn't diagnose.
