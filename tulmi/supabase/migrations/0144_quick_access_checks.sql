-- 0144: the presses of a widget, a notification and Activities can be written down again.
--
-- 0058 and 0059 check a press's key and a Live Activity's token with a count in the pattern ({1,320}, {32,512}). Postgres counts to 255 there and no
-- further, and says so only when a row comes: the tables were made, and every row was refused ("invalid repetition count(s)"). So each press that goes
-- through POST /v1/widgets/act answered 503 and did nothing. The same limits, said as a length beside the pattern. Safe to run again.

alter table public.quick_actions drop constraint if exists quick_actions_key_check;
alter table public.quick_actions add constraint quick_actions_key_check
  check (char_length(key) between 1 and 320 and key ~ '^[A-Za-z0-9_.:|-]+$');

alter table public.widget_activity_tokens drop constraint if exists widget_activity_tokens_token_check;
alter table public.widget_activity_tokens add constraint widget_activity_tokens_token_check
  check (char_length(token) between 32 and 512 and token ~ '^[0-9a-f]+$');
