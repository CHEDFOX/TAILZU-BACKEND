# A person's own servers (My servers)

A person connects their servers and X0 works on the live machine: it checks health, reads logs and files, and, asked each time, runs commands, edits
files and restarts services. Builds, tests and deploys are commands like any other.

**Off by default.** `SERVERS=true` turns it on. It needs `CONNECTORS=true`, `CONNECTOR_TOKEN_KEY` and migration 0146. Before turning it on, the xode on npm
must be 0.2.0 or later: an older one does not know `xode server`.

Code: `tulmi/src/servers/` (the feature), `tulmi/src/routes/servers/` (HTTP, the socket, the install script), `experience/bots/screens/you/serversPage.ts`
(the page), `shared/servers/*.cjs` (what is run, a copy: section 4), and in TAILZU-DESKTOP `cli/src/server/` with `cli/src/commands/server.js` (what runs on
the server). Tests: `tests/servers*.test.ts`, `cli/test/server.test.js`.

## 1. Two ways in

**One line on the server** (the usual way; Linux).

```
curl -fsSL https://api.x0bot.com/server.sh | sh
```

It puts xode in a folder of its own (`/opt/x0` for root, `~/.x0/app` for anyone else; Node beside it when the server has none new enough), shows a code, and
the person approves it in the app (`bots.link`, a device link of kind `server`). The approved poll gives that server a key of its own (`xsv_…`; the table keeps
its hash), kept there in `~/.config/xode/server.json`. A systemd service (`x0-server`) then holds one connection OUT to `WS /v1/servers/connect`: no port is
opened. X0 can do what the account that ran the line can do. `… | sh -s -- --look-only` lets it look and never change anything, and only that server can undo it.

On the server: `xode server status`, `xode server remove`, `journalctl -u x0-server` (every change is a line there).

**SSH**, where nothing can be installed. X0 makes a key pair for that one server and shows the line that puts the public half in `authorized_keys` (with
`restrict`: no tunnels), or takes a private key the person pastes. The private half is encrypted with `CONNECTOR_TOKEN_KEY`. The server's own key is kept from the
first connection, and another one later stops everything. Only addresses on the public internet are dialled (`ssh.ts`). No password sign-in.

## 2. What it may do

To the bots it is an app, `my-servers` (`servers/connector.ts`), so choosing tools, the card and the audit are every app's.

- **Looking** asks nothing: health, services and containers, logs, folders, files, text in files.
- **Changing** asks every time (risk `destructive`), never once for good. The card has the whole command or the whole change. One too long to show whole, or with
  characters that can't be seen, is refused before it is asked. In lists that cut words short, a long one has "Read it first" in place of a yes (`bots/live.ts`).
- **Only look**, per server, in the app or on the server itself.
- **Secrets**: files that hold them (`.env`, keys, `.ssh`, …) are not read or written by the file tools, through a link either, and what looks like a password in any
  output becomes `[hidden]` before it leaves the server (over SSH: before it leaves `ssh.ts`). A command the person says yes to can still print anything. What is
  printed goes to the model that answers, like any app's result.
- An edit keeps the file as it was in `~/.x0/before`, and stops when the file changed since it was read.

A command that takes longer than 15 s goes on by itself, up to half an hour; `command_output` says how it went. Output is kept in memory only (`runs.ts`).

## 3. When things go wrong

- The connection drops: the agent comes back by itself. A job is sent once and never again; one that ended meanwhile is said again on return, and one nobody can
  account for after two minutes is `lost`, and X0 says it may or may not have been done.
- Removed in the app: the socket closes with 4410 and the key answers 410. The agent stops what it is running, forgets its key and exits 77, which systemd does not
  restart.
- **One backend process.** The sockets live in the process they dialled into, as the live bus does. Several processes need a way to pass jobs between them first.

## 4. What is run

`TAILZU-DESKTOP/cli/src/server/ops.js` is the only place a script is written: an operation's name and arguments in, a POSIX shell script out. The agent builds its
own, so it never runs a script it was sent; over SSH the backend builds it with the copy in `shared/servers/`. After changing `ops.js` or `output.js`:

```
cd TAILZU-DESKTOP && node cli/scripts/copy-ops.js ../TAILZU-BACKEND
```

The words on the wire are at the top of `cli/src/server/agent.js`.

## 5. Not there yet

Windows and Mac servers. Xode's own jobs on a server (it can build and test there with `run_command`, one yes at a time). Watching a server and saying when it is
down.
