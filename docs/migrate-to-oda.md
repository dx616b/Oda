# Move from Arn0+ to Oda

Oda installs alongside Arn0+ so you can verify the new app before removing the old one.

1. Update the existing Arn0+ installation **in place** with the migration-export build. Use the same Apps2Samsung listing/signing identity as the current install. Do not uninstall Arn0+ or install it as a second app; the exporter must read the storage that contains your settings. No `config.local.js` is needed—the exporter snapshots current on-TV preferences. Configure a duplicate test copy through Settings first if you are testing without the primary app.
2. Install Oda from Apps2Samsung when its listing is available, or install its WGT with Apps2Samsung → **Custom WGT**.
3. In the existing Arn0+ app, open **Settings → Advanced → Prepare Oda migration** and confirm the warning. It writes `oda-migration.json` to TV-shared Documents.
4. Open Oda → **Settings → Advanced → Import Arn0+ setup**. Oda imports settings, provider credentials and pinned photos, then deletes the backup after a successful import.
5. Verify Home, sources, credentials, saved photos, music, weather, Quick Picks, and the screensaver. Keep Arn0+ installed until Oda works. If automatic backup cleanup failed, Oda → **Settings → Advanced → Delete Oda migration backup**.
6. Uninstall Arn0+ yourself only after confirming the migration.

The temporary backup is **not encrypted** and contains saved passwords/API keys and pinned-photo data. It stays on the TV and is deleted after a successful import; shared Documents may be readable by other apps. Do not copy or share the file. Oda uses a separate Vetro Shard, so enable the Oda Shard in Vetro before using screen-off.

**TV validation:** End-to-end settings transfer, pinned-picture restore, and automatic file cleanup were confirmed on a Samsung QE55Q77DATXXH using the `kBn5` test copy. Other Samsung TV models still need validation before this flow is recommended generally.
