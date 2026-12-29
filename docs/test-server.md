# The test server

The same code beside the live server, with its own database, keys, files and port, so a change is tried before it is on `main`. It is
`deploy/test-up.sh`; the live server is not stopped, rebuilt or written to.

## Once

1. Make a new Supabase project for testing (the free plan is enough).
2. On the server:
   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && git pull --ff-only && ./deploy/test-up.sh'
   ```
   It makes `~/tulmi-test` and its settings file, with the live server's plain settings copied and every secret and live address left out.
3. Put the test project's `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` and `SUPABASE_DB_URL` in that file, and a model key (the live one may be used
   for models; nothing else of the live server's is accepted):
   ```bash
   ssh -t root@91.108.104.168 'nano ~/tulmi-test/tulmi/.env'
   ```

## Every time

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/test-up.sh some-branch'
```

It builds that branch, runs every migration on the test database, and answers on port 8771 of the server itself only. To reach it from a computer:

```bash
ssh -N -L 8771:127.0.0.1:8771 root@91.108.104.168
```

Then `http://127.0.0.1:8771`. To give a phone an address, point a name such as `test.` at the server and add it to the proxy, to port 8771.
`test-up.sh status` says what is on it, `test-up.sh down` stops it.

## What keeps it apart

- Its own compose project (`tulmi-test`): its own container, image and volumes.
- It does not start when its settings name the live database's project, hold any secret of the live server's other than a model's, or hold a
  live Razorpay key.
- What reaches people (push, calls, mail, payments) is off until it is given a key of its own.

The server has one disk and one processor: the two share them, so stop the test one when it is not in use.
`tulmi/tests/test-server.test.ts` runs the real script with Docker and git stood in for.
