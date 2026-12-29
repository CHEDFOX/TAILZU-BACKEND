-- Tailzu — computer tasks: whether Blip was asked for (src/computer).
--
-- Run in your Supabase SQL editor, after 0143. It can be run again. Until it has been, every task from the phone is done quietly.
--
-- blip   true: they asked for Blip himself on that computer ("show me on my laptop where export is"), so he comes out there with his
--        card and voice. false: the task is done with nothing of his on the screen, and its answer is read in Talk.

alter table public.computer_tasks add column if not exists blip boolean not null default false;
