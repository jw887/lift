# Lift — iPhone setup guide

Lift is a progressive-overload tracker that runs on your iPhone with no server. Your workouts are stored on the phone. If you set up sync, a copy is also saved to your own Google Drive.

The setup takes about 15 minutes, and you only do it once. A computer makes steps 1 and 2 easier, but you can do them on the phone too.

---

## 1. Put the app online (GitHub Pages, free)

The app is a folder of web files that needs to be hosted at a web address so Safari can install it. Your workout data is never uploaded here; only the app's code is.

1. Sign in at **github.com** and click **New repository**.
   - Name it `lift`, set it to **Public** (free Pages hosting needs a public repo), and click **Create repository**.
2. On the new repo page, click **uploading an existing file**.
3. Drag in **everything inside the `app` folder**: `index.html`, `app.js`, `algorithm.js`, `library.js`, `style.css`, `sw.js`, `manifest.webmanifest`, the three `icon-*.png` files and `LICENSE.txt`. Don't upload the folder itself. Click **Commit changes**.
4. Go to **Settings → Pages**. Under *Build and deployment*, choose **Deploy from a branch**, pick branch **main** and folder **/ (root)**, then click **Save**.
5. Wait about a minute and refresh. Pages shows your address, for example
   `https://YOUR-USERNAME.github.io/lift/`

## 2. Install it on your iPhone

1. Open that address in **Safari**. It has to be Safari, because other iOS browsers can't add web apps to the Home Screen properly.
2. Tap **Share** (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. From now on, **always open Lift from the Home Screen icon**. The installed app keeps its own data, separate from the Safari tab, and it works offline in the gym.

## 3. Google Drive sync (optional, recommended)

Sync goes through a small script that runs in your own Google account. It stores your data in a **"Lift Sync"** folder in your Drive and keeps a dated backup copy for each day you sync (the last 60 days).

1. Go to **script.google.com** and click **New project**.
2. Delete the sample code, paste in the whole contents of `google-apps-script/Code.gs`, and save (⌘S / Ctrl+S). Name the project "Lift Sync".
3. In the toolbar's function menu, select **setup** and click **Run**.
   - Google asks for permission. Click **Review permissions**, choose your account, then **Advanced → Go to Lift Sync (unsafe) → Allow**. The "unsafe" warning appears because you wrote the script yourself and Google hasn't reviewed it.
4. The **Execution log** at the bottom shows `SYNC KEY (paste into the Lift app): …`. Copy that key.
5. Click **Deploy → New deployment**, click the gear icon and choose **Web app**:
   - *Execute as:* **Me**
   - *Who has access:* **Anyone**
   - Click **Deploy** and copy the **Web app URL**, which ends in `/exec`.
6. In Lift, go to **Settings → Google Drive sync**, paste the URL and the key, and tap **Save & sync now**. The badge at the top should change to **☁︎ Synced**.

After that, Lift syncs automatically when you open it, a few seconds after you make changes, and when you finish a workout. If you're offline, it waits and syncs once you're back online.

**About "Anyone":** this setting only lets the phone app reach the script without a Google sign-in. Every request still needs your secret key, and the script only touches its own folder. If the key ever leaks, run `rotateKey` in the script editor and paste the new key into the app.

**New phone, or data lost:** install the app (step 2), enter the same URL and key, and it will merge your Drive copy back in. *Settings → Replace this phone's data with the Drive copy* does a full restore.

**Inbox (plans from Claude or another device):** make a folder called `inbox` inside "Lift Sync". Any Lift backup `.json` dropped there is merged into your data the next time the app syncs (newest change wins, the same rule the app uses), then moved to the trash. A file that can't be read is renamed `FAILED-…` and left alone.

**Garmin runs (optional):** in the script's Project Settings → Script properties, add `GARMIN_PERSONAL_API_KEY` (from connect.garmin.com → Personal API token), then run `connectGarmin` once. New runs arrive in Lift every hour, ticked against your plan, with pace, HR and cadence.

**If you edit Code.gs later:** use **Deploy → Manage deployments → Edit → Version: New version**, so the same URL keeps working.

---

## Using it

- **Plans:** create a plan or start from the 3-day template. Add days and exercises, and set the number of sets. Tap **set weight** to give an exercise its starting working weight.
- **Workout:** tap **Start** on a day. Each set is pre-filled with its target. Change the numbers if you did something different, then tap **✓**. A rest timer starts after each set. Tap **Finish workout** when you're done.
- **Progression** (from FitnessTrack's algorithm):
  - When a set reaches the top of its rep range, the weight goes up and the reps reset to the bottom of the range.
  - When you hit the target but are still below the top, the target goes up by 1 rep.
  - When you fall short, the target holds at what you did, so you have to beat it before it moves.
  - Two bad sessions in a row on the same set lower its weight by one step.
  - Two strong sessions in a row speed progression up, and two weak sessions slow it down.
  - When most lifts stall at once, the app suggests a deload week.
- **Rep ranges and increments:** change them per exercise under Plans → Exercise library → ✎.
- **History:** shows past workouts, plus per-exercise estimated 1-rep-max trend charts.
- **Backups:** *Settings → Export backup* saves a file to Files or iCloud Drive, even if you don't use Google sync.

## Updating the app

Replace the changed files in your GitHub repo. Then open `sw.js` and change `CACHE = 'lift-v1.0.0'` to a new value (for example `lift-v1.0.1`), so phones download the new version. Close and reopen the app twice to pick it up.

## Credits

The progression algorithm and exercise library come from [FitnessTrack](https://github.com/Gman0909/FitnessTrack) by Giuliano Maciocci, released under the MIT License (see `app/LICENSE.txt`).
