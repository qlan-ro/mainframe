# Mobile releases

Install the frozen pnpm workspace from the repository root and run
`pnpm build:types`. Run EAS commands from `packages/mobile`.

Dispatch **Mobile release** for a cloud build and upload to the stores.
The workflow uses the repository's `EXPO_TOKEN` secret and the signing
credentials configured in EAS.

For a signed local iOS build, provide `credentials.json` and the signing
files outside version control, then run:

```sh
eas build --local --platform ios --profile production-local
```

Upload the IPA with Transporter or `node scripts/upload-testflight.mjs`.
The script uses the current EAS login to retrieve the App Store Connect key.
Set `MAINFRAME_ASC_KEY_ID` and `MAINFRAME_ASC_APP_ID` for the target app.

Before submitting, install the TestFlight build on a physical iPhone and
verify LAN pairing, push notifications, image attachment, sandbox preview,
and permission and plan cards. Supply the store metadata and reviewer access
through App Store Connect.
