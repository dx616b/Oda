# Migrate from Arn0+ to Oda

Oda installs as a separate app. This guided, same-TV transfer copies your saved launcher setup; it does not install or remove apps for you.

## Before you start

- Install Oda alongside Arn0+; do not uninstall Arn0+ yet.
- Both apps must include the migration actions (**Settings → Advanced → Prepare Oda migration** in Arn0+, and **Import Arn0+ setup** in Oda).
- The transfer uses the TV's shared **Documents** storage. Confirm this works on your TV before removing Arn0+.

## Transfer your setup

1. In Arn0+, open **Settings → Advanced → Prepare Oda migration**.
2. Choose a passphrase of at least 8 characters and confirm it. Arn0+ writes an encrypted `oda-migration.json` backup to shared Documents.
3. Open Oda, choose **Settings → Advanced → Import Arn0+ setup**, and enter the same passphrase.
4. Oda imports saved preferences, provider configuration, credentials, shortcuts, and saved-photo metadata and image data, then restarts.
5. Check Home, wallpaper sources, music, weather, Quick Picks, screensaver settings, and saved photos. Keep Arn0+ installed until you are satisfied.
6. After confirming the transfer, choose **Settings → Advanced → Delete Oda migration backup**, then uninstall Arn0+ yourself.

The backup is encrypted locally with AES-GCM and a passphrase-derived key; it is not uploaded. The passphrase is never stored by either app. Temporary caches, app scans, and current playback state are not transferred. Vetro's Shard is installed separately: Oda uses the **Oda** Shard, so enable it in Vetro before using screen-off.

If Documents access or import fails, leave Arn0+ installed and report your TV model, Tizen version, and Oda/Arn0+ versions. Do not uninstall the source app until Oda works.
