# A meeting in the room

A meeting the person is in, in person: they say what it is about, the phone records it, and when it ends X0 works out who said what,
how each voice sounds, and tells them honestly what it makes of it. Then a push, and the meeting's page.

Code: `src/room` (read.ts, service.ts), `routes/bots/room.ts`, the hook in `routes/writing/transcribe.ts`, the screens
`screens/bots/roomPage.ts` (`bots.room`, `bots.room.meeting?m=`), migration `0142_room.sql`, the role `room_read`. Switch: `ROOM`
(on by default). The voice guess's model: `ROOM_VOICE_MODEL` (default `gpt-audio-mini`; empty: every voice "unclear").

## Recording, with the app as it is

No app update was needed. The app's own recorder (`recordVoice`) takes at most ten minutes and sends what it took to
`POST /v1/transcribe-clean` with the language it is given. The meeting screen gives it `room:<id>`: the server keeps that part for the
meeting (R2 when there is a bucket, else memory) and answers at once without transcribing, and the recorder's `onDone` starts the next
part. So a meeting is part after part with only the moment of sending between them, at most twelve parts (two hours).

Stop sets `r.stop` and taps the recorder: the part being taken is sent, and `onDone`, seeing the stop, posts `/v1/room/<id>/end`. The
phone has to stay on the meeting screen while it records: leaving the screen ends the recording (the recorder belongs to it). On a build
that says `KeepAwake` (sent over the air) the screen says `keepAwake` while it records, so the phone does not lock. The screen asks the
person to let everyone in the room know they are recording.

**What the screens say.** The meeting screen is titled "Ready when you are" until Start is tapped and "Recording" only once the
recorder is on. In the list an earlier meeting reads as its day and its length in words ("22 Dec · 14 min"): a bare "14:25"
beside a date read as a time of day. Blip's stage is as wide as he is, so he stands in the middle over words that are centred.

## Reading it (once it ends, in the background)

1. The parts are joined into one small file (ffmpeg: mono, 16 kHz, 32 kbit/s mp3; an hour is about 14 MB, under OpenAI's 25 MB).
2. Who said what, over the whole meeting at once, so a voice keeps one label throughout: OpenAI's diarizing model first
   (`NOTES_DIARIZE_OPENAI_MODEL`, chosen by the person), the server's other speech services after it (notes/speakers.ts).
   Speakers are "Person 1, 2…" in the order they first speak.
3. Each voice's sound: a few seconds of each speaker's longest turn to an audio model, which answers male, female or unclear. It is a
   guess about a voice, shown as one ("female voice"), and the reader is told not to lean on it.
4. What X0 makes of it (`room_read`, the strong tier, up to `READ_CAP_PAISE`): a headline; its honest take, to the person, in Xobe's
   voice (witty, wise, plain; a telling-off if they fumbled); each person's part and stance; the moments that mattered; what went on under
   the words; agreed, still open, risks, what to do next. A very long transcript keeps its start and end and shortens the middle.
5. The sound is deleted (before the meeting is marked read); the row keeps the transcript, the speakers and the reading. The person gets
   `inperson_ready` (or `inperson_failed`, with why), and the screens are told (`bot:room`).

Every model call runs as the person and goes on their meter. Nothing said is logged.

## Routes

    GET    /v1/room                 the last twenty
    POST   /v1/room/start           { situation } -> 201 { meeting }
    GET    /v1/room/:id             { meeting }
    POST   /v1/room/:id/end         read now, in the background
    DELETE /v1/room/:id             the meeting and any sound still kept

## Needs a live check

On a real phone: that the recorder carries on from part to part through a long meeting, whether it keeps going with the screen locked
(the build has background audio on, but the ten-minute timer is the app's JavaScript), and how the diarization does in a real room.
