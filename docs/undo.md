# Taking back a bad release

Each part goes back in one step. The code on `main` is still the bad one afterwards, so revert the commit there too, or the next release
brings it out again.

| What | How | What people see |
|---|---|---|
| The server | `undo.sh server` | the build before, in seconds; nothing is built |
| The desktop app | `undo.sh desktop`, then a new build of the good code | nobody new gets the bad one; copies already on it move to the good one by themselves |
| The desktop's overlay pages | `undo.sh ui` | the bundle before, at the next check |
| The phone app's updates | GitHub → TAILZU-FRONTEND → Actions → **Undo the last update** | the update before, the next time the app is opened |
| A store build of the phone app | none: a new build through the store | |

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh list'
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh server'
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/undo.sh desktop'
```

## The server

`deploy/ship.sh` keeps the image it replaces as `tailzu-backend:before`. A build that never answers its health check is taken back by
`ship.sh` itself. One that answers but is wrong is taken back with `undo.sh server`; running it again goes forward again. The database is
not touched: migrations only add, so the code before runs on it.

## The desktop app

`deploy/receive-download.sh` keeps the last few installers in `downloads/kept/<version>/`.

1. `undo.sh desktop` offers the build before again, from that moment. A copy already on the bad build stays there: an app never updates to a
   lower number.
2. For those copies, open TAILZU-DESKTOP → Actions → **Desktop build** → Run workflow, and put the last good commit in the `commit` box. The good code goes
   out under a new, higher number, and every copy takes it by itself.

A Mac gets the installer its macOS can open (`desktopRelease.ts`): both the main one and the one for older Macs are kept and taken back.

## The phone app

The workflow `undo-update.yml` finds the newest update, sends the one before it out again, and says in its summary which went and which came
back. "Only show" looks without changing anything. An update for an older app version is taken back by its group id, from expo.dev. An update
goes out only after the app's own tests have passed.

## Tested

`tulmi/tests/ship-undo.test.ts` and `tulmi/tests/desktop-release.test.ts` run the real scripts with Docker and git stood in for;
TAILZU-FRONTEND's `tools/ci/last-update.test.mjs` tests which update is taken back.
