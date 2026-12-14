# Developer kit

Source, build step and tests for Family Health Record (Build 10). Made-up test data only.

| Path | What |
|---|---|
| `src/Index.src.html` + `src/_base.css` | The app's source. `_base.css` is inserted at `/*BASE_CSS*/`. |
| `tools/build_index.py` | Builds `../index.html`. Refuses if any `<script>` contains `//` or `/*`. |
| `test/gasmock.js` | Strict mock of the Apps Script services, loading `../server/Code.gs`. |
| `test/gastest.js` | 24 owner flows inside Apps Script (google.script.run), including the notebook. |
| `test/familytest.js` | 32 steps: family codes, notebook access, filtering, refused writes, uploads, file access, tokens, dose linking, Notion import, phone screens. |
| `test/githubtest.js` | The installed app through `doPost`: connect link, medicine types and history, double-tap guard, restart, offline queue, copy on the phone, family share link, lock. |

```
npm install
npx playwright install chromium
npm run build
npm test
```
Each suite must end with `ERRORS: none` or `ALL PASSED`. Screenshots go to `test/output/` (not committed).
