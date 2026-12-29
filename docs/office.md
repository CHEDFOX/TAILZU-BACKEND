# Word, Excel and PowerPoint files

"Make me a leave letter in Word", "put these in Excel", "ek ppt bana do". A bot writes the file, X0 keeps it with the person's own files, and the
answer has a button that opens it. Asked about it after ("change row three", "make it shorter"), the bot has the file's own words in front of it and makes
it again. Code: `tulmi/src/office/`. No new service, no new model, no new dependency, no migration.

## The pieces

| File | What it does |
| --- | --- |
| `office/tool.ts` | the `make_file` tool a bot is given, where the file is kept (`officePort`), and whether a message is about such a file (`wantsFile`) |
| `office/index.ts` | checks what the bot wrote (`readAsk`) and makes the file (`makeOffice`): the same words are the same file, byte for byte |
| `office/word.ts` | Word: headings, lists, tables, quotes, code and links in Word's own styles, A4, the page's number at its foot |
| `office/sheet.ts` | Excel: numbers, dates, money (₹, $, €, £) and shares as what they are, the headings bold and kept in sight, formulas as formulas |
| `office/formula.ts` | what a formula comes to, worked out here and kept beside it, because a phone's preview and a mail app draw only that |
| `office/slides.ts` | PowerPoint: a cover, then a title with points, words or a table; the words as large as the slide has room for |
| `office/marks.ts`, `office/package.ts` | the bot's Markdown read into blocks; the parts of a file packed (the zip is the edit desk's, `cinema/handoff/zip.ts`) |

## Who can make one

X0's own bots, but the language bot and the cinema bot, when the person themselves is talking to them. Never a bot the person made (its owner gave it no
such skill), never an API caller, never a job in the background. Three files an answer at most.

A file is written whole in the tool's own arguments. So a message that is about a file (`wantsFile`, or one with an office file on it) gives the bot room
for 6,000 tokens in place of 1,500, about eight pages, and up to 500 paise for that ask (`bots/service.ts FILE_MAKE_PAISE`); the bot's day still holds it.
When the budget cannot hold that room it goes back to the usual, and a short file still fits.

## Where it is kept, and its link

`media/service.ts keepMade`: the bytes in R2 and the bot's own words as the file's text, for as long as the person's files are kept (`MEDIA_KEEP_DAYS`),
marked `meta.made`. Without the media feature or without R2 there is no tool: a file nobody can open is not made.

`GET /v1/files/<user>/<id>/made?exp=&sig=` gives it as a download to a link signed for exactly that person and that file, for a week. Only a file marked
`made` is ever served there. The thread makes the link new each time a turn is read (`media/link.ts freshLink`), so an old turn's button still opens it.
Set `MEDIA_LINK_SECRET`, or every link ends when the server restarts.

## What is in it is only words

A formula that fetches from the web, starts a program or names another file is written as words (`safeFormula`). A formula this code does not understand is
written with no answer kept, never with a wrong one: Excel works it out when it opens the file. Every word is escaped, and characters XML has no room for
are left out. `tests/office.test.ts` checks that every part of every file is well formed and names only parts that are there; the three kinds were opened
and drawn with LibreOffice and read back with openpyxl, python-docx and python-pptx when this was written.

## Asked about it after

`front/open.ts filesMeant`: a message that sends no file is about the photo, the document or the made file of the last exchange, or, when its words name
one, the newest of its kind in the last few turns. The bot is handed its words as it is for a file that was sent (`docs/front-door.md` section 6).
