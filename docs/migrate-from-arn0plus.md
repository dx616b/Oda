# Migrate from Arn0+ to Oda

Oda installs as a separate app. This guided, same-TV transfer copies your saved launcher setup; it does not install or remove apps for you.

## Before you start

- Update Arn0+ **in place** with a build that has **Prepare Oda migration**. Use the same Apps2Samsung listing/signing identity as the existing install. Do not uninstall it or install a second Arn0+ copy; either can leave the old settings behind.
- Install Oda alongside Arn0+; do not remove Arn0+ yet.
- Both companion services must be running on the same TV. The transfer uses dynamically discovered localhost companion ports, not shared Documents storage.
- No `config.local.js` is needed; Arn0+ saves a snapshot of its current on-TV preferences. A fresh duplicate starts with defaults, so configure it in Settings first if you are testing a copy.

## Transfer your setup

1. In the existing Arn0+ installation, open **Settings → Advanced → Prepare Oda migration**.
2. Confirm the warning. Arn0+ sends a one-time JSON payload to its companion over localhost. Credentials and pinned photos are unencrypted in companion memory for up to 10 minutes; no file is written.
3. Open Oda and choose **Settings → Advanced → Import Arn0+ setup**. Oda discovers the Arn0+ companion port at runtime, receives the payload over localhost, restores saved preferences, provider configuration, credentials, shortcuts, and pinned image data, then acknowledges the transfer and restarts.
4. Check Home, wallpaper sources, music, weather, Quick Picks, screensaver settings, and saved photos. Keep Arn0+ installed until you are satisfied.
5. If cleanup failed, choose **Settings → Advanced → Discard pending Arn0+ transfer**. Then uninstall Arn0+ yourself.

The transfer is not uploaded or encrypted. Other local apps may be able to access the companion endpoint while the transfer is pending. Oda clears it after successful import; if import fails, Arn0+ remains unchanged so you can retry. Temporary caches, app scans, and current playback state are not transferred. Vetro's Shard is installed separately: Oda uses the **Oda** Shard, so enable it in Vetro before using screen-off.

If companion discovery or import fails, leave Arn0+ installed and report your TV model, Tizen version, and Oda/Arn0+ versions. Do not uninstall the source app until Oda works.
