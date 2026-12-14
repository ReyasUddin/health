# Setup: from the Apps Script app to the installed app (Build 10)

About 15 minutes, once. You need the laptop for steps 1–3 and the phone for step 4.

## 1. Put the files on GitHub (skip if they are already there)

1. On github.com create a **public** repository named `health` (no README).
2. Upload everything from this folder (or let Claude push it).
3. Repository › **Settings › Pages** › Source: **Deploy from a branch** › Branch: `main`, folder `/ (root)` › Save.
4. After about a minute, https://reyasuddin.github.io/health/ shows the app's "Connect this phone" screen.

## 2. Update the server in your Google Sheet

1. Open the Google Sheet **Family Health Record** › Extensions › **Apps Script**.
2. Open **Code.gs**, select everything, delete it, and paste the whole of `server/Code.gs`. Save (Ctrl+S).
3. Open the HTML file **Index**, select everything, delete it, and paste the whole of `index.html`. Save. (This keeps your old script.google.com link working with the same app. Optional, but recommended.)
4. Check **Services** on the left lists **Drive API** once. If it is missing: Services (+) › Drive API › Add.
5. In the toolbar choose **setup** and press **Run**. Allow the permissions if asked.
6. Open **Execution log**. It shows `Your owner code: XXXX-XXXX`. Write it down somewhere private (it is also in the app under Sheet & backup › Family access).

What setup changes in the Sheet: missing tabs and columns are added (Build 9: **Type** on Medicines; Build 10: the **Notebook** tab) and the **AI guide** tab is rewritten for the current build. No rows are changed.

## 3. Give the "Anyone" deployment the new version

The installed app talks to the deployment whose access is **Anyone** (the one you made for family).

1. Deploy › **Manage deployments**.
2. Click the deployment that says **Who has access: Anyone** (usually named Family). If you have two, use one and archive the other.
3. Pencil (Edit) › Version: **New version** › Deploy.
4. Copy its **Web app URL** (it ends in `/exec`).
5. Do the same New version step for your own deployment ("Only myself") so the old link shows the same build too.

No "Anyone" deployment yet? Deploy › New deployment › type **Web app** › Execute as: **Me** › Who has access: **Anyone** › Deploy, then copy the URL.

## 4. Connect your phone

1. On the phone open https://reyasuddin.github.io/health/ in Chrome.
2. Paste the `/exec` link from step 3, type your **owner code**, leave **Remember this phone** ticked, and tap **Open my records**.
3. Install it: Chrome ⋮ › **Install app** (or Add to Home screen). On iPhone: Safari › Share › **Add to Home Screen**.

From now on it opens from the home screen at once, shows the last saved copy immediately, and updates from the Sheet in the background.

## 5. Family members

1. In the app: **Sheet & backup** (top right) › Family access. The server link is already filled in; press **Save** once.
2. Each existing code shows a **Share** button. It copies a message with a link that already contains the server link, plus their code. Send it on WhatsApp.
3. They open the link, type the code, and install the app the same way. They see only the people their code opens.

The old family link (script.google.com/…/exec) keeps working too, after step 3.

## 6. Later updates

- **Only the app changed** (most updates): replace the files on GitHub. Phones get the new version the next time the app is opened twice (it loads the saved copy first, then fetches the new one in the background).
- **The server changed too:** repeat step 2 (Code.gs, and Index if you use the old link), run setup, then step 3 (New version on both deployments).
- The footer of the app shows the build number. If the app says the link "didn't answer like Family Health Record", step 2 or 3 was missed.

## If something doesn't work

| What you see | What to do |
|---|---|
| "That link asks for a Google sign-in" | The deployment isn't "Who has access: Anyone". Use the Anyone deployment's link (step 3). |
| "That link didn't answer like Family Health Record" | The deployment still runs the old Code.gs. Do step 2, then step 3 (New version). |
| "That code isn't right" | Check the code in Sheet & backup › Family access (owner code at the bottom). After 20 wrong tries, wait 15 minutes. |
| "Offline · 3 waiting" | No internet. The changes are kept on the phone and sent when it is back. Tap it to try again. |
| "Not saved · Fix" | Google refused one change. Tap it to see why; Try again, or Discard that one change. |
| The app shows old data | Sheet & backup › Refresh now. |
