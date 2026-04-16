# Personal Command

A single-user PWA for daily governance check-ins. Pure client-side — no backend, no auth, no network.
Data lives in IndexedDB on-device. Export is copy-to-clipboard only.

## Local preview

Serve the directory over HTTP (service workers and `Notification` require a secure origin):

```sh
npx http-server . -p 8080 -c-1
```

Open `http://localhost:8080`. For the PWA install flow / notifications, you'll need HTTPS or `localhost`.

## Deploy (GitHub Pages)

1. Push this directory to a GitHub repo (e.g. `personal-command`).
2. Settings → Pages → Source: `main` branch, `/` root.
3. Once live, visit the URL on the phone in Chrome and use "Add to Home screen".

All paths are relative, so it works under `https://<user>.github.io/personal-command/` without config.

## Files

- `index.html` — shell + view templates
- `app.js` — routing, IndexedDB, scoring, formatting, reminder scheduling
- `styles.css` — dark-only theme
- `sw.js` — service worker (cache-first, offline-capable)
- `manifest.json` — PWA manifest
- `icons/` — generated via `node tools/gen-icons.js`

## Regenerating icons

```sh
node tools/gen-icons.js
```

## Scoring (100 pts/day)

| Bucket | Max | Rule |
|---|---|---|
| Completion | 30 | Submitted a check-in |
| Timeliness | 10 | Full 10 if 8–11:59 PM, else 5 same-day |
| Completeness | 20 | Proportional to 15 fields answered |
| Notes | 10 | >20 chars = 10, else 0 |
| Honesty | 15 | 5 pts each for logging hard truths (cap 15): substances=yes, self-breach=yes, mood ≤3 or ≥8, Michelle strained/avoided |
| Streak | 15 | 1 pt per consecutive day, cap 15 |

The level (L1–L4) is **not** computed here. That's Claude's job during reflection.

## Notifications

Opens permission prompt from Settings. Schedules a 9:00 PM local reminder via `setTimeout` + service worker `showNotification`. The browser/OS must keep the tab/PWA alive for the timer to fire — reliable for PWA-installed use; less reliable if the tab is closed.
