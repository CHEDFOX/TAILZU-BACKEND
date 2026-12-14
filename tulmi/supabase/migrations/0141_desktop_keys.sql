-- Tailzu — the desktop app's own key (src/auth/deviceTokens.ts kind "desktop", src/routes/account/devices.ts /v1/auth/desktop/…).
--
-- Supabase can end the desktop app's sign-in for reasons of its own (a refresh token presented twice, an answer lost on the way),
-- and the person was signed out again and again. The app now also keeps a key of its own, made once while signed in, in the same
-- table as the terminals' tokens: only its SHA-256 is kept. It signs nothing in as a bearer; the server trades it for a fresh
-- one-time sign-in to the same account. It ends when the person signs out on that computer, or the account is being deleted.
--
-- Can be run again. Needs 0066 (device_tokens). Without it the desktop app works as before: it just has no key to fall back on.

alter table public.device_tokens drop constraint if exists device_tokens_kind_check;
alter table public.device_tokens add constraint device_tokens_kind_check check (kind in ('cli', 'desktop'));
