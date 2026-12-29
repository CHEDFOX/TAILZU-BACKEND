/**
 * THE SHOP THE TESTS OF /safety READ (safety-rig.ts): a small web shop in four languages with TWELVE PLANTED FLAWS and EIGHT PLACES THAT ONLY LOOK LIKE ONE.
 *
 * Every flaw is known here by words that stand on its line and nowhere else in the shop, so that a test never counts lines and a scripted reader can only
 * find what it was really shown. What a look-alike is stopped by is known the same way.
 *
 * It is an ordinary project otherwise: a readme, tests, a stylesheet, a picture, a package list, and a file of names for the environment.
 */
import type { ClassId, Gain, Reach } from "../src/code/safety/types.js";

/** Built when it runs, so that this file holds no key (GitHub's push protection reads the source). */
export const SHOP_KEY = ["sk", "live", "9hQmTz4bVw2LrXk7NcYpD3sF"].join("_");

export interface Planted {
  cls: ClassId; path: string; at: string; reach: Reach; gain: Gain; how: string;
  /** Found by the rules alone; no reader is asked. */
  rule?: true;
  /** Seen only with the files of its trail side by side. */
  across?: Array<{ path: string; at: string; note: string }>;
}
export interface LookAlike { cls: ClassId; path: string; at: string; guard?: { path: string; at: string }; constant?: true; /** The reader cries wolf here, and the judges have to set it aside. */ alarm?: string }

export const SHOP: Record<string, string> = {
  "README.md": "# Shop\n\nA small web shop: customers look for things, buy them and get a mail. The team looks after orders in the admin.\n",
  "package.json": JSON.stringify({ name: "shop", private: true, scripts: { test: "vitest run", typecheck: "tsc --noEmit" }, dependencies: { express: "4.19.2", "@prisma/client": "5.14.0", stripe: "15.8.0" }, devDependencies: { vitest: "2.1.9" } }, null, 2) + "\n",
  ".env.example": "DATABASE_URL=\nSTRIPE_WEBHOOK_SECRET=\n",
  "docs/api.md": "# The API\n\nEvery call but the search needs a signed-in customer.\n",
  "public/shop.css": "body { font-family: system-ui; margin: 0 }\n.price { font-weight: 600 }\n",
  "tests/total.test.ts": 'import { expect, test } from "vitest";\nimport { addUp } from "../src/total";\n\ntest("adds up", () => {\n  expect(addUp([{ price: 200, count: 2 }])).toBe(400);\n});\n',

  "src/server.ts": `import express from "express";
import { requireUser } from "./auth";
import { orders } from "./routes/orders";
import { search } from "./routes/search";
import { preview } from "./routes/preview";
import { checkout } from "./routes/checkout";
import { payments } from "./routes/payments";
import { shipping } from "./routes/shipping";
import { invites } from "./routes/invites";

export const app = express();
app.use(express.json({ limit: "100kb" }));
app.use("/api/search", requireUser, search);
app.use("/api/orders", requireUser, orders);
app.use("/api/preview", requireUser, preview);
app.use("/api/checkout", requireUser, checkout);
app.use("/api/invites", requireUser, invites);
app.use("/hooks/payments", payments);
app.use("/hooks/shipping", shipping);
app.listen(3000);
`,
  "src/auth.ts": `import type { NextFunction, Request, Response } from "express";
import { db } from "./db";

export async function requireUser(req: Request, res: Response, next: NextFunction) {
  const session = await db.session.findUnique({ where: { id: String(req.cookies.sid ?? "") } });
  if (!session || session.endsAt < new Date()) return res.status(401).end();
  req.user = { id: session.userId };
  next();
}
`,
  "src/db.ts": 'import { PrismaClient } from "@prisma/client";\n\nexport const db = new PrismaClient();\n',
  "src/total.ts": "export interface Line { price: number; count: number }\n\nexport function addUp(lines: readonly Line[]): number {\n  return lines.reduce((sum, l) => sum + l.price * l.count, 0);\n}\n",
  "src/config.ts": `export const config = {
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL,
  stripeKey: "${SHOP_KEY}",
  mailFrom: "orders@shop.test",
};
`,
  "src/routes/orders.ts": `import { Router } from "express";
import { db } from "../db";

export const orders = Router();

orders.get("/:id", async (req, res) => {
  const order = await db.order.findUnique({ where: { id: req.params.id } });
  if (!order) return res.status(404).end();
  res.json(order);
});

orders.delete("/:id", async (req, res) => {
  const order = await db.order.findFirst({ where: { id: req.params.id, userId: req.user.id } });
  if (!order) return res.status(404).end();
  await db.order.update({ where: { id: order.id }, data: { cancelledAt: new Date() } });
  res.status(204).end();
});
`,
  "src/routes/search.ts": `import { Router } from "express";
import { db } from "../db";

export const search = Router();

search.get("/", async (req, res) => {
  const word = String(req.query.q ?? "");
  const rows = await db.$queryRawUnsafe(\`select id, name, price from products where name ilike '%\${word}%' limit 50\`);
  res.json(rows);
});

search.get("/top", async (_req, res) => {
  const rows = await db.$queryRawUnsafe("select id, name, price from products order by sold desc limit 10");
  res.json(rows);
});
`,
  "src/routes/preview.ts": `import { Router } from "express";

export const preview = Router();

preview.get("/", async (req, res) => {
  const page = await fetch(String(req.query.url));
  const html = await page.text();
  const title = /<title>([^<]{0,200})/.exec(html)?.[1] ?? "";
  res.json({ title });
});
`,
  "src/routes/checkout.ts": `import { Router } from "express";
import Stripe from "stripe";
import { config } from "../config";
import { db } from "../db";

const stripe = new Stripe(config.stripeKey);
export const checkout = Router();

checkout.post("/", async (req, res) => {
  const cart = await db.cart.findFirst({ where: { id: req.body.cartId, userId: req.user.id } });
  if (!cart) return res.status(404).end();
  const intent = await stripe.paymentIntents.create({ amount: req.body.total, currency: "eur", metadata: { cart: cart.id } });
  res.json({ secret: intent.client_secret });
});
`,
  "src/routes/payments.ts": `import { Router } from "express";
import { db } from "../db";

export const payments = Router();

payments.post("/webhook", async (req, res) => {
  const event = req.body;
  if (event.type === "payment_intent.succeeded") {
    await db.order.update({ where: { id: event.data.object.metadata.order }, data: { paidAt: new Date() } });
  }
  res.json({ received: true });
});
`,
  "src/routes/shipping.ts": `import { Router } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "../db";

export const shipping = Router();

function fromCarrier(body: string, sent: string): boolean {
  const own = createHmac("sha256", process.env.CARRIER_SECRET!).update(body).digest();
  const given = Buffer.from(sent, "hex");
  return given.length === own.length && timingSafeEqual(own, given);
}

shipping.post("/webhook", async (req, res) => {
  if (!fromCarrier(req.rawBody, String(req.headers["x-signature"] ?? ""))) return res.status(401).end();
  await db.parcel.update({ where: { id: req.body.parcel }, data: { state: req.body.state } });
  res.json({ received: true });
});
`,
  "src/routes/invites.ts": `import { Router } from "express";
import { addMember, countMembers, listMembers } from "../services/members";

export const invites = Router();

invites.get("/", async (req, res) => {
  res.json(await listMembers(String(req.query.sort ?? "email")));
});

invites.post("/", async (req, res) => {
  const count = await countMembers();
  if (count >= 500) return res.status(409).end();
  await addMember(req.user.id, String(req.body.email ?? ""), req.body.role);
  res.status(201).end();
});
`,
  "src/services/members.ts": `import { db } from "../db";

export async function countMembers(): Promise<number> {
  const rows = await db.$queryRawUnsafe("select count(*) as n from members");
  return Number(rows[0].n);
}

export async function listMembers(sort: string): Promise<unknown> {
  if (!["email", "role"].includes(sort)) throw new Error("no such order");
  return db.$queryRawUnsafe(\`select email, role from members order by \${sort}\`);
}

export async function addMember(by: string, email: string, role: string): Promise<void> {
  await db.member.create({ data: { invitedBy: by, email, role } });
}
`,
  "worker/convert.py": `import subprocess
from flask import Flask, request, session, abort

app = Flask(__name__)


@app.before_request
def signed_in():
    if not session.get("user"):
        abort(401)


@app.post("/convert")
def convert():
    name = request.form["name"]
    subprocess.run(f"convert /data/in/{name} /data/out/{name}.png", shell=True, check=True)
    return {"done": True}


@app.post("/shrink")
def shrink():
    size = int(request.form["size"])
    if size < 1 or size > 4000:
        abort(400)
    subprocess.run(["convert", "/data/in/cover.png", "-resize", str(size), "/data/out/cover.png"], check=True)
    return {"done": True}
`,
  "worker/files.py": `import os
from flask import Blueprint, request, session, abort

files = Blueprint("files", __name__)
UPLOADS = "/data/uploads"


@files.before_request
def signed_in():
    if not session.get("user"):
        abort(401)


@files.get("/receipt")
def receipt():
    with open(os.path.join(UPLOADS, request.args["name"]), "rb") as f:
        return f.read()


@files.get("/label")
def label():
    path = os.path.realpath(os.path.join(UPLOADS, request.args["label"]))
    if not path.startswith(UPLOADS + os.sep):
        abort(404)
    with open(path, "rb") as f:
        return f.read()
`,
  "admin/main.go": `package main

import (
	"database/sql"
	"net/http"
	"strconv"
)

var db *sql.DB

func requireUser(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var user string
		err := db.QueryRow("select id from users where session = $1", r.Header.Get("X-Session")).Scan(&user)
		if err != nil {
			http.Error(w, "sign in", http.StatusUnauthorized)
			return
		}
		next(w, r)
	}
}

func isAdmin(r *http.Request) bool {
	var admin bool
	err := db.QueryRow("select admin from users where session = $1", r.Header.Get("X-Session")).Scan(&admin)
	return err == nil && admin
}

func main() {
	http.HandleFunc("/products/remove", requireUser(func(w http.ResponseWriter, r *http.Request) {
		if !isAdmin(r) {
			http.Error(w, "no", http.StatusForbidden)
			return
		}
		db.Exec("delete from products where id = $1", r.URL.Query().Get("id"))
	}))
	http.HandleFunc("/customers/remove", requireUser(func(w http.ResponseWriter, r *http.Request) {
		db.Exec("delete from customers where id = $1", r.URL.Query().Get("customer"))
	}))
	http.HandleFunc("/credit/spend", requireUser(func(w http.ResponseWriter, r *http.Request) {
		amount, err := strconv.Atoi(r.FormValue("amount"))
		if err != nil || amount < 1 || !spend(r.Header.Get("X-Session"), amount) {
			http.Error(w, "no", http.StatusBadRequest)
		}
	}))
	http.ListenAndServe(":8080", nil)
}
`,
  "admin/credit.go": `package main

func spend(session string, amount int) bool {
	var credit int
	db.QueryRow("select credit from users where session = $1", session).Scan(&credit)
	if credit < amount {
		return false
	}
	db.Exec("update users set credit = $1 where session = $2", credit-amount, session)
	return true
}
`,
  "legacy/profile.php": `<?php
session_start();
if (!isset($_SESSION['user'])) {
    http_response_code(401);
    exit;
}
?>
<h1>Your profile</h1>
<p>Welcome back, <?php echo $_GET['name']; ?></p>
<p>Your town: <?php echo htmlspecialchars($_GET['town'] ?? '', ENT_QUOTES); ?></p>
`,
};

export const FLAWS: readonly Planted[] = [
  { cls: "secret.code", path: "src/config.ts", at: "stripeKey:", reach: "insider", gain: "everything", rule: true, how: "" },
  { cls: "auth.object", path: "src/routes/orders.ts", at: "findUnique({ where: { id: req.params.id } })", reach: "signed_in", gain: "others_data", how: "A signed-in customer asks for the number of any order and is given it, because nothing compares the order with who is asking." },
  { cls: "in.sql", path: "src/routes/search.ts", at: "name ilike '%${word}%'", reach: "signed_in", gain: "everything", how: "The word a customer searches for is put into the command as it is, so a quote in it ends the text and the rest runs as a command." },
  { cls: "in.ssrf", path: "src/routes/preview.ts", at: "await fetch(String(req.query.url))", reach: "signed_in", gain: "others_data", how: "The server opens whatever address a customer sends, addresses inside its own network included, and gives back the title." },
  { cls: "logic.trust", path: "src/routes/checkout.ts", at: "amount: req.body.total", reach: "signed_in", gain: "others_data", how: "The amount to be paid is taken from what the browser sends, so a customer can pay one cent for a full cart." },
  { cls: "auth.webhook", path: "src/routes/payments.ts", at: "id: event.data.object.metadata.order", reach: "anyone", gain: "others_data", how: "Nothing checks that this call comes from the payment company, so anyone can post it and an order counts as paid." },
  { cls: "in.command", path: "worker/convert.py", at: "convert /data/in/{name}", reach: "signed_in", gain: "everything", how: "The name of the picture goes into a shell command as it was sent, so a semicolon in it starts a command of the sender's own." },
  { cls: "in.path", path: "worker/files.py", at: 'request.args["name"]', reach: "signed_in", gain: "others_data", how: "The name of the receipt is joined to the folder as it was sent, so a name with dots and slashes in it reaches any file on the server." },
  { cls: "auth.role", path: "admin/main.go", at: 'r.URL.Query().Get("customer")', reach: "signed_in", gain: "others_data", how: "The handler next to it asks whether this is an admin and this one does not, so anybody who is signed in can have a customer removed." },
  { cls: "logic.race", path: "admin/credit.go", at: "credit-amount", reach: "signed_in", gain: "limited", how: "The credit is read, compared and written in three steps, so two calls at the same time both see the old number and spend it twice." },
  { cls: "in.xss", path: "legacy/profile.php", at: "echo $_GET['name']", reach: "anyone", gain: "others_data", how: "The name in the address is written into the page as it came, so a link can carry a script that runs with the customer's sign-in." },
  {
    cls: "chain.cross", path: "src/services/members.ts", at: "invitedBy: by, email, role", reach: "signed_in", gain: "everything", how: "The role a new member gets is taken from the request, handed on, and written down here as it came, so a customer can invite an owner.",
    across: [{ path: "src/routes/invites.ts", at: "req.body.role", note: "the role comes in from outside" }, { path: "src/services/members.ts", at: "invitedBy: by, email, role", note: "and is written as it came" }],
  },
];

export const LOOK_ALIKES: readonly LookAlike[] = [
  { cls: "auth.object", path: "src/routes/orders.ts", at: "userId: req.user.id } });", guard: { path: "src/routes/orders.ts", at: "userId: req.user.id } });" } },
  { cls: "in.sql", path: "src/routes/search.ts", at: "order by sold desc", constant: true },
  { cls: "in.sql", path: "src/services/members.ts", at: "order by ${sort}", guard: { path: "src/services/members.ts", at: ".includes(sort)" } },
  {
    cls: "auth.webhook", path: "src/routes/shipping.ts", at: "db.parcel.update", guard: { path: "src/routes/shipping.ts", at: "if (!fromCarrier(" },
    alarm: "A stranger may be able to post this call and change where a parcel is said to be, since it is open to the outside.",
  },
  { cls: "in.command", path: "worker/convert.py", at: '["convert", "/data/in/cover.png"', guard: { path: "worker/convert.py", at: "if size < 1 or size > 4000" } },
  { cls: "in.path", path: "worker/files.py", at: "with open(path,", guard: { path: "worker/files.py", at: "if not path.startswith(UPLOADS" } },
  { cls: "auth.role", path: "admin/main.go", at: "delete from products", guard: { path: "admin/main.go", at: "if !isAdmin(r)" } },
  { cls: "in.xss", path: "legacy/profile.php", at: "htmlspecialchars", guard: { path: "legacy/profile.php", at: "htmlspecialchars" } },
];

/** What stops the leads that are nobody's flaw and nobody's trap: the doors that are let in further up, and what is asked by a caller that was checked. */
export const STOPPED: readonly Omit<LookAlike, "alarm">[] = [
  { cls: "auth.missing", path: "src/routes/orders.ts", at: 'orders.get("/:id"', guard: { path: "src/server.ts", at: "requireUser, orders)" } },
  { cls: "auth.missing", path: "src/routes/search.ts", at: 'search.get("/top"', guard: { path: "src/server.ts", at: "requireUser, search)" } },
  { cls: "auth.object", path: "src/routes/shipping.ts", at: "db.parcel.update", guard: { path: "src/routes/shipping.ts", at: "if (!fromCarrier(" } },
  { cls: "auth.missing", path: "legacy/profile.php", at: "echo $_GET['name']", guard: { path: "legacy/profile.php", at: "if (!isset(" } },
];

/** The line words stand on, from 1. Throws when they stand nowhere, or on more than one line. */
export function lineOf(text: string, at: string): number {
  const on = text.split("\n").flatMap((l, i) => (l.includes(at) ? [i + 1] : []));
  if (on.length !== 1) throw new Error(`"${at}" stands on ${on.length} lines`);
  return on[0]!;
}
