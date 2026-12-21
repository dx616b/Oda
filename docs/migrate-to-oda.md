# Moving from Arn0+ to Oda

Oda installs as a separate app. Keep Arn0+ installed until you have configured and verified Oda.

Automatic migration is not currently supported. The experimental companion-to-companion JSON transfer has been removed: Samsung Tizen's SMACK policy denied cross-package localhost TCP on the test TV, even with both services listening on valid ports. Root access could reach both endpoints, but normal packaged apps could not.

Dynamic companion ports remain supported for each app's own resource readings and local companion actions. This does not enable communication between apps.

Shared-storage file access passed the corrected single-app Lab test. Cross-app file access and a complete settings transfer still need validation; there is no replacement migration action in this build. No migration payload is held or served by the companion.
