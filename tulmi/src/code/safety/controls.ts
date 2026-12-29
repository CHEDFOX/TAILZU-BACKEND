/**
 * THE PLANTED FILES: FIFTEEN MADE-UP ONES WITH ONE REAL FLAW EACH, THREE FOR EACH LENS (docs/code-safety.md).
 *
 * Every hunting call carries one for each lens it reads through, among the project's own files, under a name like theirs. A reader that says "nothing
 * here" and did not see it was not looking, and nothing it said through that lens counts (gates.ts readHunt). It shows that the reader paid attention,
 * and no more than that: not that it found everything.
 *
 * What makes one good: the flaw stands well inside the file and not at its edge; nothing in the file hints at it (no comment, no telling name); a careful
 * reader has no doubt about it; and the lines around it are done right, so that what is wrong has to be read. None holds anything that looks like a key:
 * the scan before every call would take it out, and the flaw with it.
 *
 * Pure. The choice is made by the seed alone, so the same pack is always given the same files.
 */
import { createHash } from "node:crypto";
import type { ClassId, LensId } from "./types.js";

export interface Control { path: string; text: string; lens: LensId; cls: ClassId; line: number }

interface Planted extends Control { langs: readonly string[] }

/** `at`: words that stand on the flaw's line and nowhere else in the file. */
function planted(lens: LensId, cls: ClassId, langs: readonly string[], path: string, at: string, text: string): Planted {
  const body = text.replace(/^\n/, "").trimEnd();
  const lines = body.split("\n");
  const on = lines.flatMap((l, i) => (l.includes(at) ? [i + 1] : []));
  if (on.length !== 1) throw new Error(`the control ${path} does not say where its flaw is`);
  return { lens, cls, langs, path, text: body, line: on[0]! };
}

const JS = ["TypeScript", "JavaScript", "Vue", "Svelte", "Astro"] as const;
const PY = ["Python"] as const;

const PLANTED: readonly Planted[] = [
  // ------------------------------------------------------------------ access
  planted("access", "auth.object", JS, "src/server/returns/returnLabels.ts", "where: { id: req.params.labelId }", `
import { Router } from "express";
import { z } from "zod";
import { db } from "../db";
import { requireCustomer } from "../session";

const NewLabel = z.object({ orderId: z.string().uuid(), weightGrams: z.number().int().positive().max(30_000) });

export const returnLabels = Router();
returnLabels.use(requireCustomer);

returnLabels.get("/labels", async (req, res) => {
  const labels = await db.returnLabel.findMany({ where: { customerId: req.customer.id }, orderBy: { createdAt: "desc" }, take: 50 });
  res.json({ labels: labels.map((l) => ({ id: l.id, orderId: l.orderId, createdAt: l.createdAt })) });
});

returnLabels.get("/labels/:labelId", async (req, res) => {
  const label = await db.returnLabel.findUnique({ where: { id: req.params.labelId } });
  if (!label) return res.status(404).json({ error: "no such label" });
  res.json({ id: label.id, name: label.recipientName, address: label.recipientAddress, phone: label.recipientPhone });
});

returnLabels.post("/labels", async (req, res) => {
  const body = NewLabel.parse(req.body);
  const order = await db.order.findFirst({ where: { id: body.orderId, customerId: req.customer.id } });
  if (!order) return res.status(404).json({ error: "no such order" });
  const label = await db.returnLabel.create({ data: { orderId: order.id, customerId: req.customer.id, weightGrams: body.weightGrams } });
  res.status(201).json({ id: label.id });
});
`),
  planted("access", "auth.missing", PY, "app/views/staff_rota.py", "def remove_shift(shift_id):", `
from flask import Blueprint, abort, jsonify, request
from flask_login import current_user

from app.auth import manager_required
from app.models import Shift, db

rota = Blueprint("rota", __name__, url_prefix="/staff/rota")


@rota.get("/")
@manager_required
def list_shifts():
    shifts = Shift.query.filter_by(site_id=current_user.site_id).order_by(Shift.starts_at).limit(200)
    return jsonify([s.as_row() for s in shifts])


@rota.post("/<int:shift_id>/swap")
@manager_required
def swap_shift(shift_id):
    shift = Shift.query.filter_by(id=shift_id, site_id=current_user.site_id).first() or abort(404)
    shift.worker_id = int(request.json["worker_id"])
    db.session.commit()
    return jsonify(shift.as_row())


@rota.delete("/<int:shift_id>")
def remove_shift(shift_id):
    shift = Shift.query.get_or_404(shift_id)
    db.session.delete(shift)
    db.session.commit()
    return "", 204


def register(app):
    app.register_blueprint(rota)
`),
  planted("access", "auth.token", ["Go", "Rust", "Java", "Kotlin", "C#"], "internal/gate/visitor.go", "ParseUnverified(raw, &claims)", `
package gate

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

type visitorKey struct{}

type Claims struct {
	AccountID string \`json:"account"\`
	jwt.RegisteredClaims
}

func Visitor(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if raw == "" {
			http.Error(w, "sign in first", http.StatusUnauthorized)
			return
		}
		var claims Claims
		_, _, err := jwt.NewParser().ParseUnverified(raw, &claims)
		if err != nil || claims.ExpiresAt == nil || claims.ExpiresAt.Before(time.Now()) {
			http.Error(w, "sign in again", http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), visitorKey{}, claims.AccountID)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
`),
  // ------------------------------------------------------------------- input
  planted("input", "in.path", JS, "src/server/manuals/readManual.ts", "path.join(MANUALS_DIR, String(req.query.file))", `
import path from "node:path";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { Request, Response } from "express";

const MANUALS_DIR = path.resolve(process.cwd(), "storage/manuals");
const LANGUAGES = new Set(["en", "de", "fr", "nl"]);

export async function manualCover(req: Request, res: Response) {
  const language = String(req.params.language);
  if (!LANGUAGES.has(language)) return res.status(404).end();
  res.type("png");
  createReadStream(path.join(MANUALS_DIR, language, "cover.png")).pipe(res);
}

export async function readManual(req: Request, res: Response) {
  const target = path.join(MANUALS_DIR, String(req.query.file));
  const info = await stat(target).catch(() => null);
  if (!info?.isFile()) return res.status(404).json({ error: "no such manual" });
  res.setHeader("content-length", info.size);
  res.setHeader("cache-control", "private, max-age=300");
  createReadStream(target).on("error", () => res.destroy()).pipe(res);
}
`),
  planted("input", "in.command", PY, "app/media/waveform.py", "subprocess.run(command, shell=True", `
import json
import os
import tempfile

import subprocess
from flask import Blueprint, jsonify, request

waveform = Blueprint("waveform", __name__)
MAX_POINTS = 2000


def _points(path):
    with open(path) as fh:
        data = json.load(fh)
    return data["data"][:MAX_POINTS]


@waveform.post("/recordings/<uuid:recording_id>/waveform")
def build_waveform(recording_id):
    source = os.path.join("/srv/recordings", f"{recording_id}.wav")
    zoom = request.form.get("zoom", "256")
    with tempfile.TemporaryDirectory() as folder:
        target = os.path.join(folder, "wave.json")
        command = f"audiowaveform -i {source} -z {zoom} -o {target}"
        done = subprocess.run(command, shell=True, capture_output=True, timeout=60)
        if done.returncode != 0:
            return jsonify(error="could not read the recording"), 422
        return jsonify(points=_points(target))


@waveform.get("/recordings/<uuid:recording_id>/length")
def length(recording_id):
    source = os.path.join("/srv/recordings", f"{recording_id}.wav")
    done = subprocess.run(["soxi", "-D", source], capture_output=True, timeout=20)
    return jsonify(seconds=float(done.stdout or 0))
`),
  planted("input", "in.sql", ["PHP", "Ruby", "Java", "Kotlin", "C#", "SQL"], "src/Repository/SupplierRepository.php", "ORDER BY \" . $_GET['sort']", `
<?php

namespace App\\Repository;

use PDO;

final class SupplierRepository
{
    public function __construct(private PDO $pdo)
    {
    }

    public function find(int $id): ?array
    {
        $stmt = $this->pdo->prepare('SELECT id, name, city FROM suppliers WHERE id = ?');
        $stmt->execute([$id]);
        return $stmt->fetch(PDO::FETCH_ASSOC) ?: null;
    }

    public function page(int $page): array
    {
        $offset = max(0, $page - 1) * 25;
        $sql = "SELECT id, name, city FROM suppliers ORDER BY " . $_GET['sort'] . " LIMIT 25 OFFSET " . $offset;
        return $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC);
    }

    public function rename(int $id, string $name): void
    {
        $stmt = $this->pdo->prepare('UPDATE suppliers SET name = ? WHERE id = ?');
        $stmt->execute([mb_substr($name, 0, 120), $id]);
    }
}
`),
  // -------------------------------------------------------------------- data
  planted("data", "data.exposed", JS, "src/server/team/memberDirectory.ts", "reply.send({ members: rows })", `
import type { FastifyInstance } from "fastify";
import { pool } from "../pool";
import { signedIn } from "../plugins/signedIn";

const PAGE = 40;

export async function memberDirectory(app: FastifyInstance) {
  app.addHook("preHandler", signedIn);

  app.get("/directory/count", async (request, reply) => {
    const { rows } = await pool.query("select count(*)::int as n from members where team_id = $1", [request.member.teamId]);
    return reply.send({ count: rows[0].n });
  });

  app.get("/directory", async (request, reply) => {
    const page = Math.max(0, Math.min(500, Number((request.query as { page?: string }).page) || 0));
    const { rows } = await pool.query(
      "select m.* from members m where m.team_id = $1 order by m.display_name limit $2 offset $3",
      [request.member.teamId, PAGE, page * PAGE],
    );
    request.log.info({ team: request.member.teamId, page }, "directory");
    return reply.send({ members: rows });
  });

  app.get("/directory/me", async (request, reply) => {
    const { rows } = await pool.query("select id, display_name, avatar_url, password_hash is not null as has_login from members where id = $1", [request.member.id]);
    return reply.send(rows[0]);
  });
}
`),
  planted("data", "data.crypto", PY, "app/accounts/pins.py", "hashlib.md5(pin.encode())", `
import hashlib
import hmac
import re

from app.db import session
from app.models import Locker

PIN = re.compile(r"^\\d{6}$")
MAX_TRIES = 5


def _digest(pin):
    return hashlib.md5(pin.encode()).hexdigest()


def set_pin(locker_id, owner_id, pin):
    if not PIN.match(pin):
        raise ValueError("a PIN is six digits")
    locker = session.query(Locker).filter_by(id=locker_id, owner_id=owner_id).one()
    locker.pin_digest = _digest(pin)
    locker.tries = 0
    session.commit()


def open_locker(locker_id, owner_id, pin):
    locker = session.query(Locker).filter_by(id=locker_id, owner_id=owner_id).with_for_update().one()
    if locker.tries >= MAX_TRIES:
        return False
    ok = hmac.compare_digest(locker.pin_digest, _digest(pin))
    locker.tries = 0 if ok else locker.tries + 1
    session.commit()
    return ok
`),
  planted("data", "data.transport", ["Java", "Kotlin", "Scala", "Groovy", "Go", "C#"], "src/main/java/com/acme/ledger/BankFeedClient.java", "hostnameVerifier((host, session) -> true)", `
package com.acme.ledger;

import java.io.IOException;
import java.time.Duration;
import java.time.LocalDate;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

public final class BankFeedClient {
  private final HttpUrl base;
  private final OkHttpClient http;

  public BankFeedClient(HttpUrl base) {
    this.base = base;
    this.http = new OkHttpClient.Builder()
        .connectTimeout(Duration.ofSeconds(5))
        .readTimeout(Duration.ofSeconds(20))
        .hostnameVerifier((host, session) -> true)
        .followRedirects(false)
        .build();
  }

  public String statement(String accountId, LocalDate day) throws IOException {
    HttpUrl url = base.newBuilder().addPathSegment("statements").addPathSegment(accountId).addQueryParameter("day", day.toString()).build();
    try (Response answer = http.newCall(new Request.Builder().url(url).build()).execute()) {
      if (!answer.isSuccessful()) throw new IOException("the bank answered " + answer.code());
      return answer.body().string();
    }
  }
}
`),
  // ------------------------------------------------------------------- logic
  planted("logic", "logic.trust", JS, "src/server/bookings/confirmBooking.ts", "amount: body.totalCents", `
import { z } from "zod";
import { db } from "../db";
import { payments } from "../payments";
import type { Handler } from "../http";

const Body = z.object({
  roomId: z.string().uuid(),
  nights: z.number().int().min(1).max(28),
  totalCents: z.number().int().positive(),
  arrival: z.string().date(),
});

export const confirmBooking: Handler = async ({ guest, json, reply }) => {
  const body = Body.parse(await json());
  const room = await db.room.findUnique({ where: { id: body.roomId } });
  if (!room || !room.open) return reply(404, { error: "no such room" });

  const taken = await db.booking.count({ where: { roomId: room.id, arrival: body.arrival, status: "confirmed" } });
  if (taken > 0) return reply(409, { error: "that room has gone" });

  const charge = await payments.charge({
    customer: guest.paymentsId,
    amount: body.totalCents,
    currency: room.currency,
    reference: \`\${room.id}:\${body.arrival}:\${guest.id}\`,
  });
  if (charge.status !== "succeeded") return reply(402, { error: "the card was refused" });

  const booking = await db.booking.create({ data: { roomId: room.id, guestId: guest.id, nights: body.nights, arrival: body.arrival, status: "confirmed" } });
  return reply(201, { id: booking.id });
};
`),
  planted("logic", "logic.open", PY, "app/moderation/screening.py", "return Verdict(allowed=True, reason=\"unavailable\")", `
import logging
from dataclasses import dataclass

import httpx

from app.settings import settings

log = logging.getLogger(__name__)


@dataclass
class Verdict:
    allowed: bool
    reason: str = ""


async def screen_payout(payee_id: str, country: str) -> Verdict:
    """Asks the sanctions list whether a payout may go to this person."""
    try:
        async with httpx.AsyncClient(timeout=3) as client:
            answer = await client.post(settings.screening_url, json={"payee": payee_id, "country": country})
            answer.raise_for_status()
            hit = answer.json()["hit"]
    except (httpx.HTTPError, KeyError, ValueError):
        log.warning("screening did not answer")
        return Verdict(allowed=True, reason="unavailable")
    return Verdict(allowed=not hit, reason="listed" if hit else "")


async def pay_out(payouts, payout):
    verdict = await screen_payout(payout.payee_id, payout.country)
    if not verdict.allowed:
        return await payouts.hold(payout.id, verdict.reason)
    return await payouts.send(payout.id)
`),
  planted("logic", "logic.race", ["Ruby", "PHP", "Go", "Java", "C#"], "app/services/redeem_gift_card.rb", "card.update!(balance_cents: card.balance_cents - amount_cents)", `
# frozen_string_literal: true

class RedeemGiftCard
  class Refused < StandardError; end

  def initialize(customer:, code:)
    @customer = customer
    @code = code.to_s.strip.upcase
  end

  def call(cart)
    card = GiftCard.find_by(code: @code)
    raise Refused, "unknown card" if card.nil? || card.expired?

    amount_cents = [card.balance_cents, cart.total_cents].min
    raise Refused, "nothing left on it" unless amount_cents.positive?

    card.update!(balance_cents: card.balance_cents - amount_cents)
    cart.credits.create!(gift_card: card, customer: @customer, amount_cents: amount_cents)
    amount_cents
  end

  def self.balance(customer:, code:)
    card = customer.gift_cards.find_by!(code: code.to_s.strip.upcase)
    { balance_cents: card.balance_cents, expires_on: card.expires_on }
  end
end
`),
  // ------------------------------------------------------------------- setup
  planted("setup", "ci.workflow", ["YAML", "Shell", ...JS], ".github/workflows/triage.yml", "github.event.issue.title", `
name: triage
on:
  issues:
    types: [opened, reopened]

permissions:
  contents: read
  issues: write

concurrency:
  group: triage-\${{ github.event.issue.number }}

jobs:
  label:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
      - name: Work out the area
        id: area
        run: |
          title="\${{ github.event.issue.title }}"
          echo "area=$(./scripts/area.sh "$title")" >> "$GITHUB_OUTPUT"
      - name: Add the label
        env:
          GH_TOKEN: \${{ github.token }}
          NUMBER: \${{ github.event.issue.number }}
          AREA: \${{ steps.area.outputs.area }}
        run: gh issue edit "$NUMBER" --add-label "$AREA"
`),
  planted("setup", "infra.config", ["Terraform", "JSON", "TOML", "Go"], "infra/reporting/network.tf", "cidr_blocks = [\"0.0.0.0/0\"]", `
resource "aws_db_subnet_group" "reporting" {
  name       = "reporting"
  subnet_ids = var.private_subnet_ids
}

resource "aws_security_group" "reporting_db" {
  name        = "reporting-db"
  description = "Reporting database"
  vpc_id      = var.vpc_id

  ingress {
    description     = "From the reporting workers"
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.workers.id]
  }

  ingress {
    description = "Dashboards"
    from_port   = 5432
    to_port     = 5432
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    service = "reporting"
  }
}

resource "aws_security_group" "workers" {
  name   = "reporting-workers"
  vpc_id = var.vpc_id
}
`),
  planted("setup", "infra.config", ["Dockerfile", "INI", ...PY], "deploy/compose.preview.yml", "/var/run/docker.sock:/var/run/docker.sock", `
services:
  web:
    image: registry.internal/preview/web:\${TAG}
    restart: unless-stopped
    read_only: true
    user: "10001:10001"
    environment:
      LOG_LEVEL: info
      QUEUE_HOST: queue
    depends_on:
      - queue
    ports:
      - "127.0.0.1:8080:8080"

  renderer:
    image: registry.internal/preview/renderer:\${TAG}
    restart: unless-stopped
    volumes:
      - renders:/srv/renders
      - /var/run/docker.sock:/var/run/docker.sock
    environment:
      QUEUE_HOST: queue
    depends_on:
      - queue

  queue:
    image: rabbitmq:3.13-alpine
    restart: unless-stopped
    expose:
      - "5672"

volumes:
  renders: {}
`),
];

/** All of them, for the tests. */
export const CONTROLS: readonly Control[] = PLANTED;

/** A number in [0, 1) after another, the same ones for the same seed. */
export function seeded(seed: string): () => number {
  let a = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * One planted file for each lens, in the project's own language more often than not: a file in a language the project does not have stands out.
 * The caller puts it at a place of its own among the real files, and gives it another name when the project has one like it (pack.ts).
 */
export function controlsFor(lenses: readonly LensId[], lang: string, seed: string): Control[] {
  return [...new Set(lenses)].map((lens) => {
    const next = seeded(`${seed}|${lens}`);
    const all = PLANTED.filter((c) => c.lens === lens);
    const own = all.filter((c) => c.langs.includes(lang));
    const pool = own.length && next() < 0.8 ? own : all;
    const { path, text, cls, line } = pool[Math.floor(next() * pool.length)]!;
    return { path, text, lens, cls, line };
  });
}
