# Build the Android app (APK) with GitHub

The APK is built by GitHub, like your Save Studio project. It is the same web app packed into a small Android WebView app, so it works offline and needs no Google sign-in.

## One-time setup
1. Upload this project to your repo (zip plus the unzip workflow, as before).
2. In the repo go to **Add file > Create new file**, name it `.github/workflows/apk.yml` and paste in the contents of `.github/workflows/apk.yml` from this project (GitHub will not accept workflow files from the unzip step). Commit.
3. Open the **Actions** tab, pick **Build Android APK** and press **Run workflow**.

## Get the APK
- About 3 to 5 minutes later, open the repo's **Releases** (right side of the repo page), open **Fixture Sim APK (latest)** and download `FixtureSim.apk`. Open it on your phone and allow "install unknown apps" when asked.
- It is also kept under the run's **Artifacts** as a zip.

Every push that changes `public/` or `android/` rebuilds it. A new APK installs over the old one because it uses a fixed signing key (`android/app/debug.keystore`, the standard public debug key).

## Notes
- Your data (teams, tournaments) is stored inside the app. The browser version on GitHub Pages has its own separate data.
- Export buttons save CSV and Excel files to your phone's Downloads folder. "Copy for Sheets" copies to the clipboard.
- Android 10 or newer is required.
