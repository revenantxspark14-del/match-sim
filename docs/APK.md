# Getting an APK

You need the site live on GitHub Pages first (see the README). This app has no sign-in, so the packaging is simple.

## Option A: install from Chrome
Open the site in Chrome on Android, then menu → **Install app**. It gets its own icon and opens without the browser bar.

## Option B: an .apk file with PWABuilder
1. Go to https://www.pwabuilder.com and enter your site address.
2. Press **Package for stores → Android**. Set a **Package ID** such as `io.github.YOURNAME.fixturesim`.
3. In the options, set **Signing key** to **New** (not None), then **Download Package**.
4. Unzip. Install the signed `.apk` on your phone. Keep the `signing.keystore` file and its passwords safe. Never commit them to GitHub.

## Removing the address bar
A packaged app shows a browser bar until your site proves it belongs to the app. This needs a file at the **root of your domain**: `https://YOUR-NAME.github.io/.well-known/assetlinks.json`.

If you already made this file for another app on the same GitHub account, add this app to the same file by adding a second entry to the list inside it (one entry per app, each with its own package name and fingerprint). Otherwise follow PWABuilder's instructions and create it in a repository named `YOUR-NAME.github.io`, with an empty `.nojekyll` file next to the `.well-known` folder.
