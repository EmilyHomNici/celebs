# Who's that?

A home-screen web app for learning who well-known people are, in about five minutes a day.

- `docs/` is the app. It is published with GitHub Pages and holds no personal data.
- `script/Code.gs` connects it to a private Google Sheet. The list, photo links and progress live in the Sheet.

Libraries: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), both MIT. Photos load from Wikimedia Commons, with credits shown in the app.

Tests: `node --test test/*.test.cjs`

After changing anything in `docs/`, raise `VERSION` in `docs/sw.js` so phones pick it up.
