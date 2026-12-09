# SLC SMS Campaigns

Desktop SMS campaign program (Twilio) for SLC Universal Auctions.

- `update/` holds the automatic-update package that installed copies download by themselves.
- To publish an update: bump `version` in `package.json`, run `node scripts/make-update.js "notas" "notes"`, commit and push.
- Customer data, opt-outs and the Twilio key live only on the user's computer (`%APPDATA%\SLC Campanas SMS\data`), never here.
