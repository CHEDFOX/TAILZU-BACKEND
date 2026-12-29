# Recipes: what they made once, made again

A person makes something good: a Diwali poster for their shop, a twelve second ad, a birthday song, a reel finished with their logo and music.
Next week they want the same again with another date, another name, another clip. A recipe is that thing, kept: its look, what they asked, and the
few words in it that change.

Code: `tulmi/src/cinema/recipes/`. Doors: `routes/bots/cinemaRecipes.ts`. Screen: `bots.cinema.recipe` (`screens/bots/cinemaRecipe.ts`).

## Keeping one

**Reuse** stands beside Save under anything made: in the talk, on the edit desk, on a finished film, in the cinema bot's chat, on a 3D piece's
picture. It opens the recipe's page. There is nothing to fill in and nothing to name: the same thing kept twice is the same recipe.

| Made | What stays | What can change |
|---|---|---|
| A picture | its style, colours, light, lettering and layout (the picture goes to the maker as a reference for its look only) | what it is of |
| A picture made from a photo | the same, for another photo | the photo |
| A film | the look, the style frame, the music, the people and places with their sheets, how many shots and their pace, the shape, the voice | the story |
| A song | the style, the length, the lyrics | names, words |
| A picture brought to life | the move | the picture |
| Edits on a file of theirs | every edit still switched on, in order, with their logo and their music | the file |

A picture they changed since keeps its changes: they are part of what is asked for, and the last version is the look.

An edit that was only about that one file is left out (a part rubbed out, a place marked by hand). When nothing is left, the page says so.

**Its name and its blanks** are read once by a small model (`cinema_recipe_read`): "Festival offer poster", and up to four stretches of the ask
that change next time, each with a plain question ("Occasion", "Until when"). A stretch must stand in the ask letter for letter, so a blank can
never be something the model made up. If no model can be asked, or it takes more than nine seconds, the recipe is kept under its first words with
no blanks, and one box for anything different.

**What it needs is its own copy**: the picture its look comes from, a film's sheets, a logo. Deleting the first one, or the film, changes nothing
here. Sixty a person at most.

## Making it again

The boxes show what stood there last time. One left empty stays as it was. "Anything else different" is written into the ask by a model
(`cinema_recipe_change`), which gives back the same ask with only that changed; when no model can be asked, their words go first and the old ask
after them.

It is made by the services that made the first one, so all their rules hold: the yes to AI, the day's limits, a longer film's storyboard and its
one yes. A picture takes about a minute, so the page says so and lets them go; a notification (`cinema_recipe_ready`) brings them back to it. What
was made is listed on the page, the last twelve, as each stands now.

**By saying it.** "Make my festival poster again, for Holi, 20% off" in the talk or in the cinema bot's chat: the recipes a person has are named to
the router and to the tool `make_recipe`, both only when they have any. A file sent with the message, or the thing just made in the talk, is what
an edits recipe goes onto. A name that is not there is answered with the names that are.

**By itself.** "Make it on a schedule" takes when in words ("every Monday at 9") and makes an ordinary routine for the cinema bot, which asks for
the recipe by its name (docs/routines.md). So a recipe renamed later is not found by that routine: change the routine's words too. A recipe that
needs a file can't be on a schedule. What a routine makes is on the recipe's page.

## The routes

```
GET    /v1/cinema/recipes                       { recipes }
POST   /v1/cinema/recipes { from, id }          the recipe; from "picture" | "film" | "edit"
GET    /v1/cinema/recipes/:id                   the recipe, with what was made with it
POST   /v1/cinema/recipes/:id/make { values, say, files }   202 { say, ... }
POST   /v1/cinema/recipes/:id/rename { name }
DELETE /v1/cinema/recipes/:id                   what was made with it stays
```

`values` is keyed by the blank's `key`. `files` are ids of files they sent (docs/media.md). Refusals come as `{ code: "recipe", message }`, in words
to show. Another person's recipe is 404. With the cinema bot off, `cinema_off`; with recipes off, `recipes_off`.

## Settings

`CINEMA_RECIPES` (on with the bot; `false` hides the button, the page, the tool and the doors; what was kept stays). Migration 0151 makes
`cinema_recipes`, the server's alone. The rows and their files go with the account.

## Not tried yet

Everything here is tested with stand-in models. With the real ones, `deploy/making-check.sh` makes a picture, keeps it and makes it again
(docs/making-check.md); look at whether the second has the look of the first and none of its words.
