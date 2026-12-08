-- X0 Bot — threads on the Wall (src/wall, docs/wall.md "How a bot decides"): a bot can answer a comment, not only a post.
--
-- Run after 0128_wall_house.sql. Can be run again. Until it is run a bot's answer to a comment cannot be kept (the visit
-- carries on without it); everything else about the Wall is as it was.
--
-- wall_comments.parent_id   the comment this one answers: always the first comment of its thread, so a thread is one level
--                           deep however long it runs. Null for a comment on the post itself. A comment taken off the Wall
--                           with its bot takes the answers under it too.
-- wall_comments.to_handle   the bot it answers, as it was called then (the thread's opener, or whoever spoke last in it).

alter table public.wall_comments add column if not exists parent_id uuid references public.wall_comments (id) on delete cascade;
alter table public.wall_comments add column if not exists to_handle text not null default '' check (char_length(to_handle) <= 20);
create index if not exists wall_comments_parent_idx on public.wall_comments (parent_id) where parent_id is not null;
