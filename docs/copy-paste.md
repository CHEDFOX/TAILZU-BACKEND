# Copy and paste in a chat

Nothing in a chat could be copied. A bot's answer, the words you sent, a picture someone shared: on the phone a long press
did nothing, and in the window a right-click did nothing. And a picture on the clipboard (a screenshot, something copied
from Photos or a browser) could not be pasted into the type box at all.

Now everything a chat shows can be copied, and a picture pasted into the box goes on the message, as a picked photo does.
This holds for every chat: Xobe, each bot's own chat, Xode, a space, a person.

* [1. What a person can do](#1-what-a-person-can-do)
* [2. The three capabilities](#2-the-three-capabilities)
* [3. The server](#3-the-server)
* [4. The phone](#4-the-phone)
* [5. The window](#5-the-window)
* [6. Older builds](#6-older-builds)
* [7. Where everything is](#7-where-everything-is)
* [8. Tests, and what needs a live check](#8-tests-and-what-needs-a-live-check)

## 1. What a person can do

| | Phone | Window |
|---|---|---|
| Your words, a bot's words | long press: the system's own select and Copy | select and Ctrl/⌘ C, or right-click → Copy |
| A whole answer | **Copy** under it (beside Share and Report) | the same |
| A picture | long press: the picture is copied | right-click → Copy Image |
| A picture on the clipboard | long press in the box → **Paste** (every build, over the air) | Ctrl/⌘ V in the box |
| Files copied in Finder or Explorer | — | Ctrl/⌘ V in the box (up to 8, one upload each) |
| The insert card's Paste | the picture if there is one, else the words | the same |

Copy takes an answer's markdown marks off (`**Goa**` is "Goa", a `# ` heading its words) and keeps its lines and lists.
Pasted words stay words: only a paste that carries files, and no words of its own, is taken as files.

## 2. The three capabilities

A build says what it can (`capabilities.components`); the server sends the new props and actions only to a build that said so.
All three are in `shared/types/sdui.ts`, section "Copy and paste in a chat".

| Capability | Means | Phone | Window |
|---|---|---|---|
| `TextSelect` | a Text's `selectable: true` is honoured | yes | yes |
| `CopyImage` | runs the action `{ kind: "copyImage", url, message? }` | yes | no (its right-click copies a picture; it has no long press) |
| `PasteFiles` | a TextField or MentionField runs `on.onPasteFiles` with a pasted file; `uploadFile` knows `pick: "clipboard"` | yes | yes |

## 3. The server

All the rules are in one file, `tulmi/src/experience/bots/copy.ts`. Nothing there reads data or decides what a chat shows,
only how what it shows is copied.

* **Words.** `selectable(ctx, text)` marks a Text where the build has TextSelect. `copyableWords(ctx, box, words)` gives a
  phone *without* TextSelect a long press on the bubble that copies the whole message (`copyToClipboard`). The window
  selects any words without being asked, so it never gets the long press.
* **A whole answer.** `answerShare` (bots' chats and Xobe) and `reportable` (Xode) put **Copy** first: `copyWords(ctx,
  plainWords(text))`, which is `copyText` in the window and `copyToClipboard` on the phone. Both clients have run those for a
  long time, so this works on every build once the server is deployed. A turn with no words (a job's card) has no Copy.
* **A picture.** `copyablePicture(ctx, picture, url)` puts `copyPictureAction` on its long press, on a phone only: `copyImage`
  where the build has CopyImage; else, where it saves media (MediaSave), a `download` with `then: "files"`, which opens the
  share sheet with the picture in it (its Copy does the same); else nothing. https only. The window is never sent `copyImage`
  (it has no long press; its right-click copies a picture), and `tests/wiring.test.ts` holds it to that.
* **Paste.** `pasteAdd` (`media.ts`) is `uploadAdd("clipboard", …)`: the same upload into the same lists (`INSERT_PATHS`) an
  inserted photo goes to. A box gets `on.onPasteFiles` only where the build has PasteFiles **and** the server takes files
  (`canUpload`: FileUpload and `MEDIA_INGEST`): Xobe's box, each bot's chat bar, the ask bar, Xode's task box, and a space's
  or a person's composer. The insert card's Paste is `pasteAdd` with `onCancel` = the old `readClipboard`, so with no picture
  on the clipboard it puts the words in the box, as before.

Where it is drawn: `screens/bots/parts.ts` (bubble, botTurn's answerBlocks, answerShare, chatBar), `screens/bots/talkDoor.ts`
(Xobe: the bubbles, the answers, the pictures sent and made, the bar), `screens/codeWork/parts.ts` and `job.ts` (Xode's `mine`,
`theirs`, `reportable`), `screens/code/parts.ts` (the task box), `screens/spaces.ts` and `screens/spaces/feed.ts` (messages,
their pictures, the composer), `ask.ts` (the ask bar, the insert card).

## 4. The phone

The phone's JavaScript ships over the air (expo-updates); expo-clipboard is already in the binary. A long press in the box
then Paste works on every build already installed: the Paste is ours, drawn over the box (below). A build with
`modules/tulmi-paste` (the next store build) makes the box's own system Paste take the picture instead.

* **Text** (`src/sdui/components/Text.tsx`): `selectable={props.selectable === true}`.
* **copyImage** (`src/sdui/actions.ts`): downloads the picture to the cache, reads it as base64, `Clipboard.setImageAsync`,
  says "Picture copied" (knob `toast.pictureCopied`), and deletes the file.
* **The long press's Paste, over the air** (`src/sdui/components/pasteKey.tsx` `usePasteHold`, `PasteBubble`; rules in
  `pasteCore.ts`). The box reports its presses (TextInput `onPressIn`/`onPressOut`). A press held about half a second
  (knob `ui.PasteHold.holdMs`, 450 ms), with a picture and no words on the clipboard, puts up a **Paste** bubble when it ends,
  over the spot pressed, with a point towards it, as the system's menu would. Asking the clipboard what it holds
  (`hasImageAsync`, `hasStringAsync`) shows no prompt.
  * On iOS 16 and later the bubble is the system's own paste button (`ClipboardPasteButton`, UIPasteControl), which hands
    the picture over with the press, so there is no "Allow Paste". Elsewhere it is ours, and the upload reads the clipboard.
  * In an **empty** box with only a picture copied, the box's own menu is hidden (`contextMenuHidden`): it would offer
    nothing (iOS) or a Paste that pastes nothing (Android). In a box **with words** it stays, for Cut and Copy, and the bubble
    goes to the far side from the press so the two do not cover each other.
  * The bubble goes when the box is typed in or pressed again, when it loses the keyboard, when the app goes to the
    background, when the clipboard no longer holds a picture, or after 8 s (`ui.PasteHold.stayMs`).
  * Words on the clipboard: no bubble; the box's own Paste pastes them as always.

  This replaced the **Paste picture** key that sat over the box whenever a picture was copied.
* **The box's own Paste** (`modules/tulmi-paste`, armed from `src/sdui/components/pasteKey.tsx`), on a build that carries
  it; there is then no bubble. React Native's text box
  takes only words through its Paste: iOS shows no Paste at all with only a picture copied, and Android pastes a picture as
  nothing. So the box whose node has `on.onPasteFiles` is armed while it has the keyboard (`armPaste`), and then:
  * **iOS** hooks React Native's two boxes (`RCTUITextField`, `RCTUITextView`, `canPerformAction:` and `paste:`): the armed
    box offers Paste when a picture is copied, and a Paste with no words on the clipboard takes the pictures (a GIF stays a
    GIF, a PNG a PNG, anything else a JPEG). Asking whether a picture is there shows no prompt, and reading it inside a Paste
    the person chose shows no "Allow Paste". Every other box, and a Paste with words, goes on to React Native unchanged.
  * **Android** gives the armed box a content receiver for pictures and videos (`ViewCompat.setOnReceiveContentListener`):
    the long press's Paste hands them over, and so do the keyboard's picture, GIF and clipboard keys. An item with words of
    its own stays words.

  Each picture is copied into the app's cache as "Pasted picture[ n].ext" (at most 8) and sent to JavaScript ("onPasted");
  the box runs its `on.onPasteFiles` once per file, one after the other (`pasteCore.ts sendPasted`), as a picked photo goes.
  On such a binary the bubble is not shown. Asking whether there is a picture
  (`hasImageAsync`) shows no prompt. On iOS 16 and later the key is the system's own paste button (`ClipboardPasteButton`,
  UIPasteControl), which hands the picture over with the press and shows no "Allow Paste" prompt; elsewhere it is ours, and
  the upload reads the clipboard. Pressed, the key goes until the clipboard changes or the person comes back to the app.
  Used by `TextField.tsx` and `MentionField.tsx`.
* **pick "clipboard"** (`src/media/media.ts fromClipboard`): the file the box's own Paste handed over (`event.file`, a
  `file://` in the cache), else the picture the system paste button handed over (`event.data`), else `getImageAsync`; written to the cache as "Pasted picture.jpg|png" and sent like any picked file. None: `onCancel`.

## 5. The window

The window's renderer and main process ship with an installer: a new desktop build is needed for paste and the right-click
menu. Copy under answers works on today's build as soon as the server is deployed.

* **Paste** (`src/app/media.js mediaPasted`): a field with `on.onPasteFiles` carries `data-pf` (`sdui/nodes.js`), wired after
  every paint (`sdui/navigation.js`); the @ field wires its kept input once (`sdui/mention.js`). A paste that carries files
  and no words of its own (or only the copied files' names, as Finder gives them) is stopped and each file, up to 8
  (`desktop.paste.mostFiles`), goes up through the box's action, one after the other. A paste with words (a cell from a
  sheet, a paragraph from a document, which come with a picture of themselves) is left to the box.
* **pick "clipboard"** (`mediaFromClipboard`): the file the paste handed over; asked for without one (the insert card's
  Paste), the clipboard's picture as a PNG from the main process (`app:readClipboardImage`, app window only, at most 50 MB).
* **Right-click** (`src/main/contextMenu.js`, wired in `main.js` on the app window): a box being typed in gets the spelling's
  suggestions, then Cut, Copy, Paste, Select All (each only when it can); selected words get Copy; a picture (https or data:)
  gets Copy Image (`webContents.copyImageAt`, the picture as the window drew it); a link gets Copy Link. Nothing to copy: no
  menu at all.
* **Selectable words** (`sdui/nodes.js`): a Text with `selectable` gets `user-select:text`, whatever a parent says.

## 6. Older builds

A build that declares none of the three gets the tree it always had, plus the **Copy** link under answers (its action is one
every build runs). A phone without TextSelect also gets the long press that copies a whole message; a phone without CopyImage
gets the share sheet on a picture's long press if it has MediaSave, else nothing. A phone binary without `tulmi-paste` takes a
pasted picture through our long-press bubble instead of the box's own Paste; the server sends both the same tree.

## 7. Where everything is

| What | Where |
|---|---|
| The rules | `tulmi/src/experience/bots/copy.ts` |
| The contract | `shared/types/sdui.ts` "Copy and paste in a chat", `UploadPick`, `NodeEvent` `onPasteFiles`, `ActionSpec` `copyImage` |
| A pasted file's upload | `tulmi/src/experience/bots/media.ts pasteAdd` |
| Phone | `app/src/sdui/components/{Text,TextField,MentionField,pasteKey}.tsx`, `app/src/sdui/components/pasteCore.ts`, `app/src/sdui/actions.ts`, `app/src/media/media.ts`, `app/src/sdui/registry.ts` |
| Phone, native | `app/modules/tulmi-paste/` (`ios/TulmiPasteModule.swift`, `android/…/TulmiPasteModule.kt`), reached through `app/src/device/natives.ts tulmiPaste()` |
| Window | `src/app/media.js`, `src/app/sdui/{nodes,navigation,mention}.js`, `src/main/contextMenu.js`, `src/main/main.js`, `src/main/preload.js` |

## 8. Tests, and what needs a live check

* Server: `tulmi/tests/chat-copy-paste.test.ts` (words, answers, Xode, pictures, the boxes, the insert card, older builds).
* Phone: `app/src/media/mediaCore.test.ts` (a pasted file's name), `app/src/sdui/components/pasteCore.test.ts` (what the
  native Paste hands over: kept, dropped, at most 8, one upload after another; the long press's bubble: when it comes up,
  when the box's own menu is hidden, where it sits). The native code is type-checked by CI:
  `keyboard-ios.yml` job `paste` (Swift) and `keyboard-android.yml` (the Kotlin, in the full compile).
* Window: `src/app/media.test.js` (paste, Finder's files, words left alone, the insert card's Paste),
  `src/app/bots.test.js` and `src/app/mention.test.js` (the wiring), `src/main/contextMenu.test.js` (the menu).

Needs a real device: a long press in the box → our Paste bubble with a screenshot copied, on an iPhone and on Android, in an
empty box and in one with words (the bubble beside the box's own menu, not under it), and that words on the clipboard still
paste through the box's own Paste; on a build with `tulmi-paste`, the system's Paste and Gboard's clipboard chip; a long press on a selectable answer on Android (the system's
selection handles); Copy Image from the right-click on Windows and macOS; pasting a screenshot and Finder/Explorer files into
the window's box.
