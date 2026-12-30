# Migrate from Arn0+ to Oda

Oda installs as a separate app. This guided, same-TV transfer copies your saved launcher setup; it does not install or remove apps for you.

## Before you start

- Update Arn0+ **in place** with a build that has **Prepare Oda migration**. Use the same Apps2Samsung listing/signing identity as the existing install. Do not uninstall it or install a second Arn0+ copy; either can leave the old settings behind.
- Install Oda alongside Arn0+; do not remove Arn0+ yet.
- The transfer uses the TV's shared **Documents** storage. Run **Settings → Advanced → Lab → Test shared Documents read/write** on the test build before attempting migration.
- No `config.local.js` is needed; Arn0+ saves a snapshot of its current on-TV preferences. A fresh duplicate starts with defaults, so configure it in Settings first if you are testing a copy.

## Transfer your setup

1. In the existing Arn0+ installation, open **Settings → Advanced → Prepare Oda migration**.
2. Confirm the warning. Arn0+ writes `oda-migration.json` to shared Documents. The file is unencrypted and temporarily contains saved credentials and pinned photos; keep it on this TV and import it right away.
3. Open Oda and choose **Settings → Advanced → Import Arn0+ setup**. Oda imports saved preferences, provider configuration, credentials, shortcuts, and saved-photo metadata and image data, then deletes the backup after a successful import and restarts.
4. Check Home, wallpaper sources, music, weather, Quick Picks, screensaver settings, and saved photos. Keep Arn0+ installed until you are satisfied.
5. If automatic cleanup fails after a successful import, remove `oda-migration.json` from TV Documents after verifying Oda. Then uninstall Arn0+ yourself.

The temporary file is not uploaded or encrypted, and shared Documents may be readable by other apps on the TV. Oda removes it after successful import; if import fails, Arn0+ remains unchanged so you can retry. Temporary caches, app scans, and current playback state are not transferred. Vetro's Shard is managed separately. Oda prefers the **Oda** Shard but also supports the existing **Arn0+** Shard (`arn0`) as a fallback, so an enabled Arn0+ Shard can be reused.

The end-to-end settings transfer, pinned-picture restore, and automatic file cleanup were confirmed on a Samsung QE55Q77DATXXH using the `kBn5` test copy. Other Samsung TV models still need validation. If Documents access or import fails, leave Arn0+ installed and report your TV model, Tizen version, and Oda/Arn0+ versions.
