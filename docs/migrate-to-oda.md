# Move from Arn0+ to Oda

Oda installs alongside Arn0+ so you can verify the new app before removing the old one.

1. Update the existing Arn0+ installation **in place** with the migration-export build. Use the same Apps2Samsung listing/signing identity as the current install. Do not uninstall Arn0+ or install it as a second app; the exporter must read the storage that contains your settings. No `config.local.js` is needed—the exporter snapshots current on-TV preferences. Configure a duplicate test copy through Settings first if you want to test without the primary app.
2. Install Oda from Apps2Samsung when its listing is available, or install its WGT with Apps2Samsung → **Custom WGT**.
3. In the existing Arn0+ app, open **Settings → Advanced → Prepare Oda migration** and confirm the warning. Arn0+ sends a one-time JSON payload to its companion over localhost; the companion holds it in memory for up to 10 minutes.
4. Open Oda → **Settings → Advanced → Import Arn0+ setup**. Oda discovers the Arn0+ companion port at runtime, receives the payload over localhost, restores settings, provider credentials and pinned photos, then acknowledges the transfer so Arn0+ clears it.
5. Verify Home, sources, credentials, saved photos, music, weather, Quick Picks, and the screensaver. Keep Arn0+ installed until Oda works. If cleanup failed, Oda → **Settings → Advanced → Discard pending Arn0+ transfer**.
6. Uninstall Arn0+ yourself only after confirming the migration.

The transfer is **not encrypted** and contains saved passwords/API keys and pinned-photo data. It is sent over localhost and held in companion memory for up to 10 minutes; other local apps may be able to access the companion endpoint. No migration file is written. Oda uses a separate Vetro Shard, so enable the Oda Shard in Vetro before using screen-off.

**TV validation required:** Dynamic companion-port discovery and a full transfer still need confirmation on supported Samsung TV models before this flow is recommended for general use.
