# Quiet phone

A home screen made of words that a person can choose to use on Android, with their own rules for the apps that pull at them. Free, for
everyone, with nothing sold in it. All of it is on the phone: this server draws the two doors to it and knows nothing else.

## What a person can do

| | How |
|---|---|
| **The front** | Clock, date, next alarm, battery as a thin line, up to ten apps by name, an app in each bottom corner, *Ask X0* between them |
| **All apps** | Swipe up. Search as you type, letters down the side, folders, your own names, hidden apps (type the whole name to open one) |
| **Ask how long first** | A wait (10 seconds unless changed), then 1, 5, 10, 15, 30 or 60 minutes. *Not now* is the big button from the first moment |
| **Time's up** | When the minutes are spent: *Leave*, or wait again for more. Only time in the app is spent, so a call in the middle costs nothing |
| **Limit a day** | 15 minutes to 2 hours; then shut until midnight |
| **Shut it** | 1 hour to 30 days. Undo in the first minute |
| **Shut hours** | Mornings, evenings, work, or their own, by day and by app |
| **Waits** | How long each wait is, including the one before a rule is made easier. One emergency opening a day, or none |
| **Notifications** | Held in a list for three days, with a line at the hours they choose that says how many. Calls, alarms, directions and music always come through |
| **Screen time** | Today, the last seven days, unlocks, by app |
| **Grey screen** | Always, or only while an app that asks is open (Android 15 and newer) |
| **Look** | Black, white or as the phone; six kinds of letters; four sizes |
| **The way back** | *Go back to my old home screen*, in its settings. One question, never a wait |

The phone, messages in an emergency, Settings and X0 Bot itself are never asked about, shut or held (`QuietApps.never`).

## Why it is built this way

The order of the question is the evidence's: in the one large study of these waits, the button to turn back did more than the wait did, and a
message did nothing. What people complain of in other apps is written out of it: a price after the permissions, a clock that runs while
they are away from the app, a block that cannot be undone, and no easy way out.

## What it needs from the person

| | For | Without it |
|---|---|---|
| Android's own question, *set as home app* | everything | it stays off, and is not in Android's list of home screens |
| Usage access | asking wherever an app is opened from, limits, screen time | only apps opened from this home screen are asked about |
| Notification access | holding notifications | they come as always |
| Do Not Disturb access (Android 15+) | the grey screen | the screen stays in colour |

Each of the last three has one card first that says what is read, what for and where it stays. None is asked for until the thing that needs it is
turned on. It uses **no** accessibility service, no drawing over other apps, no foreground service and no list of every installed package.

## How it works

`app/modules/tulmi-quiet` in TAILZU-FRONTEND, in Kotlin. `QuietPhone.kt` is the place to start; the rules are plain Kotlin with tests
(`QuietRules`, `QuietUsage`, `QuietHold`, `QuietDoc`, `QuietWords`).

* **A process of its own**, `:quiet`, with no JavaScript in it: a fault in the app cannot take the phone's home screen with it, and it starts fast after
  a restart. The plugin adds the lines to `MainApplication` that keep React Native out.
* **Holding an app opened from anywhere.** While it is the home screen, a rule is set and the screen is on, it reads Android's own record of which app
  is in front once a second, and brings its question forward. Android lets a home screen do that. Nothing runs while the home screen is showing or the screen is dark.
* **Kept** in three files in the folder Android never backs up (`noBackupFilesDir/quiet`). JavaScript has two functions, `quietState` and
  `quietOpen`, and a test fails if a third appears.

## The switches

| | |
|---|---|
| `TULMI_ANDROID_QUIET` (TAILZU-FRONTEND `app/eas.json`) | puts it in the build. On in `development`, `preview` and `n0`; **off in `production`** until the store page says it |
| `QuietPhone1` | said by a phone whose build has it and which can change its home screen |
| `PERM_QUIET_PHONE_ANDROID` (this server) | draws the row on You and the button in Settings, and puts it on the privacy page |

## Before it goes out

1. On real phones (a Pixel, a Samsung, a Xiaomi or another with heavy battery saving), from a `preview` build: turn it on, restart the phone, open an app
   that asks from the home screen, from recent apps and from a notification, let the minutes run out, block one and undo it, hold notifications for a day, go
   back to the old home screen. Bringing the question forward over another app is the part to watch: a brand that does not allow it still asks when the app is opened from this home screen.
2. The Play listing says X0 Bot can be the phone's home screen (the words are in TAILZU-FRONTEND `docs/store-listing.md`).
3. `TULMI_ANDROID_QUIET` on in `production`, a release, and Play's review of it.
4. `ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh PERM_QUIET_PHONE_ANDROID=true && ./deploy/ship.sh'`

## Left out

* **Reels, Shorts and websites inside a browser.** It takes an accessibility service, which can read every screen; Google reviews those the most strictly
  and some phones switch them off.
* **Double tap to lock.** The same service, or making X0 Bot a device administrator.
* **iPhone.** Apple allows no other home screen, and gives its app limits only to apps made for that.
