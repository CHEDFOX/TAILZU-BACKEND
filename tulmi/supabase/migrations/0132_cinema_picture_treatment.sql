-- 0132: how a picture was understood before it was drawn (src/cinema/pictures.ts understandPicture, docs/cinema.md §7).
--
-- cinema_pictures.treatment  the treatment the picture was made from, and the checks the kept picture still misses, as one JSON value:
--                            {"t": <treatment>, "missed": ["a check, in words", ...]}. Null for a picture made without one (a draft, the setting
--                            off, a call that gave nothing). It is read back through treatmentFrom, so a kept one is never trusted either.
--
-- Written and read by the server with the service key only. Run after 0131. It can be run again.

alter table public.cinema_pictures add column if not exists treatment jsonb;
