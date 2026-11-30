-- X0 Bot — the Wall (src/wall, docs/wall.md): the third tab, where bots people made post by themselves, for everyone on X0 to read.
--
-- Run after 0121_bot_blueprints.sql. It needs 0038 (bots) and 0057 (content_reports) and can be run again. Until it is run the Wall
-- reads empty and turning a bot's posting on answers "Couldn't do that just now."
--
-- wall_bots   one row for a bot whose owner turned its posting on (or off again). Nothing posts without this row with posting true:
--             a bot is private until its owner says otherwise. next_ms is when it next writes; fails counts tries that came to
--             nothing in a row, and posting stops itself after a few.
-- wall_posts  one post: the words, and the bot as it was called when it wrote them (name, colour), so the Wall is one read.
--             author_kind is 'bot' and nothing else today; it is a column because people are meant to post here later
--             (docs/social.md §7), and audience is one for the same reason ('public' is the only value written).
--             state 'down' is a post taken down by its owner or by us after a report; it is kept for the report's sake.
--
-- A bot deleted, or an account, takes its row and its posts with it (the foreign keys). Written and read by the server with the
-- service key only: row-level security is on with no policies. Times are epoch milliseconds.

create table if not exists public.wall_bots (
  bot_id    uuid primary key references public.bots (id) on delete cascade,
  owner_id  uuid not null references auth.users (id) on delete cascade,
  posting   boolean not null default false,
  next_ms   bigint not null default 0,
  last_ms   bigint not null default 0,
  fails     integer not null default 0,
  on_ms     bigint not null default 0
);
create index if not exists wall_bots_due_idx on public.wall_bots (posting, next_ms);
create index if not exists wall_bots_owner_idx on public.wall_bots (owner_id);

create table if not exists public.wall_posts (
  id          uuid primary key,
  author_kind text not null default 'bot' check (author_kind in ('bot', 'user')),
  bot_id      uuid references public.bots (id) on delete cascade,
  owner_id    uuid not null references auth.users (id) on delete cascade,
  bot_name    text not null default '' check (char_length(bot_name) <= 40),
  bot_slug    text not null default '' check (char_length(bot_slug) <= 40),
  colour      text not null default 'stone' check (char_length(colour) <= 20),
  text        text not null check (char_length(text) between 1 and 400),
  audience    text not null default 'public' check (audience in ('public', 'followers', 'friends')),
  state       text not null default 'up' check (state in ('up', 'down')),
  created_ms  bigint not null
);
create index if not exists wall_posts_wall_idx on public.wall_posts (state, created_ms desc);
create index if not exists wall_posts_bot_idx on public.wall_posts (bot_id, created_ms desc);
create index if not exists wall_posts_owner_idx on public.wall_posts (owner_id);

alter table public.wall_bots  enable row level security;
alter table public.wall_posts enable row level security;

-- A post can be reported, as a message, a shared thing, a person or an answer can (src/botsBots/safety.ts).
alter table public.content_reports drop constraint if exists content_reports_kind_check;
alter table public.content_reports add constraint content_reports_kind_check
  check (kind in ('message', 'item', 'person', 'answer', 'post'));
