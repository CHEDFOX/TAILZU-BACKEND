/** The guide itself (x0Guide.ts): plain text for people who use X0 Bot, in the words the apps show. Nothing internal. */
export const X0_GUIDE_TEXT = `
1. WHAT X0 BOT IS
X0 Bot puts a team of bots on your phone and computer. Say what you need and the right bot takes it: Xode (your code on GitHub), Keylessbord (voice typing and rewriting in any app), Nudj (plans, reminders, calendar, to-dos), Nomaz (trips) and Talk (questions, ideas, writing). Some accounts also have Sribbu (mail and meetings), Babbl (languages), Chamen or Kutt, and you can make your own bots. X0 is the assistant behind them all; Blip is the one-eyed character in the pill who points things out.

2. THE DESKTOP APP (Windows, Mac, Linux)
It lives in the tray or menu bar; "Open X0 Bot" there opens the window. Sign in to dictate or ask.

Dictation (Keylessbord)
- Hold your Keylessbord key, speak, let go: clean text is typed where your cursor is. A quick tap keeps it listening until you tap again. Esc throws a dictation away.
- Default key: Right Ctrl on Windows and Linux, Right ⌘ on a new Mac (Macs that had X0 Bot before keep Fn). Change it in Settings › This computer › More keyboard settings.
- If the key can't be used (or on Linux Wayland), a shortcut stands in, usually Ctrl+Shift+Space (⌘+Shift+Space on a Mac). The tray menu shows which. "Dictate" in the tray always works.
- Select text, then say how to change it ("shorter", "bullet points", "in Hindi"): it's rewritten in place.
- Your words go where they belong: typed into the box in focus; a question about the screen, or words starting "X0," or "hey Blip", go to Ask; "take notes" / "stop notes" runs meeting notes; a task can go to a bot. The pill says what happened, with one tap for the other choice: "Typed · Ask instead", "Sent to … · Type it instead", "Added to … · Undo".
- "hey Blip" without a key: switch on "Wake on your voice" in the tray menu (or in Settings › This computer where it shows). It listens on this computer only for that. If it stays quiet, look beside the switch: it says when it is getting ready or has no microphone.
- The pill shows Listening, Writing, the word count or a problem. Switches in Settings › This computer: Tap to keep listening, Show the pill, Show the words as I speak, Write while I pause, Start with the computer.

Ask (Windows and Mac)
- Tap Alt twice, or pick "Ask" in the tray, and ask out loud. If Right Alt is your Keylessbord key, use Left Alt.
- It works your computer for you: open apps and sites ("open Word", "go to YouTube"), do whole tasks in them from start to finish (mail, messages, forms, bookings, documents, settings), and do things to the computer itself ("shut down in 10 minutes", "volume to 40", "dark mode", "lock it", "take a screenshot"). Asking is enough: it stops with Do it / Not now only for paying, what can't be undone, or something you didn't ask for (you can say "yes" or "no").
- It draws and writes right on your screen ("draw a star", "write hello on my screen", "make it bigger", "clear it"), and teaches an idea step by step on a board ("explain photosynthesis with a drawing").
- It shows where things are ("where's export?") with a ring while Blip points; explains errors, pages and documents out loud (click Blip, or say "show the card", to see it written); looks at your screen, charts, pictures and short clips when the answer is in them; and looks things up on the web.
- It finds, opens, moves, copies, renames, sorts or trashes files in your folders and drives, never system or app folders, with undo; writes at your cursor; and hands a task to one of your bots ("tell Nudj to remind me at 6", "ask Xode to fix the failing test in my site", "plan a Goa trip with Nomaz"): it says what the bot did, and Xode brings a repo in from GitHub first when you name one.
- It never types passwords, codes or card details: it shows "Your turn". Do that part, then press Continue (or Stop).
- Ask answers out loud from the pill; its card opens when you press the pill, ask to see it, or when it needs your OK. It's a conversation: keep asking after each answer, with no key, for about two minutes. It waits for a real pause (about two seconds) before it answers, and answers in whatever language you speak. Esc, the card's ✕ or Alt twice ends it. Mute with the card's mic button or Alt+M. Or tell it how to be: "don't speak, just show me", "talk to me again", "bigger text", "make the card wider", "put it on the left", "smaller Blip".
- Pictures are sent when needed. To be asked first, use the tray: Pictures sent without asking › Ask again for all of them.

The window
- Sidebar: Talk (Xobe's one chat, which every bot answers in; "/" picks a bot, "@" a person), Activities (Needs you, In progress, Coming up, Earlier), Your bots, Make a bot, Today, Notes, and Settings at the bottom. Talk's top bar has the bot switcher (tap the name to talk to Xobe, any one of your bots in its own chat, or Xode), Search everything, and Profile and settings. Every bot keeps one chat throughout: there are no new chats, and a dotted line marks where each session began.
- Settings: Account (Sign out, Plan and billing, Usage); This computer (your key and switches); Talking and writing (Languages; How it writes: the voices it writes in; Your words: names it should spell your way; What you call it); Notifications (What pings you); Privacy and your data (Your space: what your bots know about you, to read, correct or switch off; Your book: money owed, things lent and dates; Spaces and chats; Privacy, Blocked people, Terminal sign-ins, Download my data, Delete account); Help (Write to us: support@x0bot.com); Connected apps (Connect for each app, Sites you sign in to).
- Xode can run its tests on this computer: tray "Use this computer for Xode" and "Xode activity…", where you Allow or Don't allow each project.

Signing in
Use the same account as your phone: phone number or email (we send a 6-digit code), Continue with Google or Apple, or the QR code. For the QR: open your phone's camera, point it at the code, tap Approve in X0 Bot. No camera? On the phone go to You › Link a computer and type the code shown under the QR.

Updates
- Website version: updates install themselves when you're not using X0 Bot, and you stay signed in. You may see "X0 Bot … is ready. Click to update." or an Update card with Update now; afterwards, "Updated to …".
- Microsoft Store version: the Store updates it. If the Store's automatic updates are off or your connection is metered, an Update card appears on Talk, Activities or You: press Update now and confirm in the Store's window.

Usage
Your plan gives a monthly allowance shared by all your bots. See it in Settings › Account › Usage ("This month · 64% used · Resets …").

3. THE PHONE APP
- Two tabs: Talk and Activities. Activities has what needs you, answered right there, what is being done, what is coming up and what was done; tap a row to open it. What was said stays in Talk. The person button at the top right opens You: Your space, Spaces and chats, Connected apps, Link a computer, What pings you, Plan and billing, Your data, Privacy, Blocked people, Help. Reach any bot with "/" in Talk.
- Keylessbord keyboard, iPhone: Settings › X0 Bot › Keyboards, switch on X0 Bot, then Allow Full Access (voice needs the internet, which Full Access allows; it only takes your words after you tap its mic key). Allow the microphone when asked.
- Android: switch on X0 Bot in your keyboards and tap OK, then allow the microphone.
- The "Set up Keylessbord" card in the app has Open Settings and Show me how.
- Using it: tap the X0 key (top left), speak, tap it again. The pill on the right sets the tone. On iPhone the mic may hop to X0 Bot to turn voice on; just swipe back to your app.
- To sign in on a computer: You › Link a computer.

4. PLANS AND BILLING
- Plans: Free, Lite and Elite. Prices show only on the Pick a plan page.
- Manage on the phone in You › Plan and billing, on a computer in Settings › Account › Plan and billing: See plans or Change plan, and Cancel plan.
- On the phone you buy through the App Store or Google Play and cancel there. On a computer you pay in your browser.
- Restore Purchases is at the bottom of Pick a plan on the phone.
- Subscribed through another store? Change or cancel it there; it covers every device.

5. TROUBLESHOOTING
- "Microphone blocked": on Windows go to Settings › Privacy & security › Microphone and let desktop apps use it. On a Mac go to System Settings › Privacy & Security › Microphone and switch on X0 Bot. On iPhone go to Settings › X0 Bot › Microphone. "Microphone in use": close the other app using it. "No microphone": plug one in.
- Words copied but not typed (Mac): go to System Settings › Privacy & Security › Accessibility and switch on X0 Bot; for now paste with ⌘V. Anywhere: click into the text box first. If the pill said "Sent to …" or "Asked X0", tap "Type it instead".
- Key or shortcut not working: the tray says what's in use ("… isn't available. Talk with …"). On a Mac, allow X0 Bot in Privacy & Security › Accessibility. Or pick another key in Settings › This computer › More keyboard settings. If Fn opens emoji, set "Press 🌐 key to" to "Do Nothing" in your Mac's Keyboard settings. If another app holds the shortcut, X0 Bot moves to a free one and says which. "Dictate" in the tray always works.
- Screen Recording (Mac, for Ask): press "Open Screen Recording settings", switch on X0 Bot, and restart X0 Bot if asked. Ask also needs Accessibility on a Mac.
- "I couldn't tell which window this is": click the window you mean so it's in front, then ask again.
- "Ask doesn't look at this app": Ask never reads banking, payment, crypto, password manager, tax, health or insurance apps and sites. Do it yourself.
- Ask doesn't open: use "Ask" in the tray (Ask isn't on Linux).
- Ask stops before you finish: it takes a pause of about two seconds as the end, so keep going, or speak a little closer to the microphone if the room is loud.
- Ask's voice sounds flat, like the computer's own: its own voice has a daily amount and needs the internet; it is back the next day.
- Signed out unexpectedly: open X0 Bot from the tray and sign in again the same way; the phone QR is quickest.
- QR sign-in fails: "This code ran out" or "Not approved on your phone": press Show a new code, scan, tap Approve. Codes last 5 minutes. The phone must be signed in to your own account, or it says "This account can't approve it". "Couldn't make a code": check your connection, or use your number or email.
- Store update not arriving: the Store gets each version a couple of hours after the website. Turn on automatic app updates in the Store, or use the Update card. If the Store opens on X0 Bot's page, press Update there. Don't install the website version over the Store one.
- Website version won't update on a Mac: move X0 Bot into Applications; it can't update itself while it runs from the disk image.
- Out of words ("Out of words this month"): the window opens on Usage, which shows when it resets. Tap "Get more with a plan" or wait for the reset.
- "X0 Bot needs your OK before it sends anything to AI services": turn on Send to AI services in Privacy (phone: You › Privacy; computer: Settings › Privacy and your data › Privacy).
- Phone keyboard says "Allow Full Access" or "Open X0 Bot once…": do what it says, then try again.
`;
