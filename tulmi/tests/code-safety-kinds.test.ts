/**
 * WHAT ONLY A TEXT PROVES ABOUT ITS FILE (src/code/safety/kinds.ts kindIn, kindText.ts), and what comes of a risky line nobody would be asked about (ledger.ts):
 *   - a program is read, whatever its name or its folder looks like; a test is one when its text is written with what tests are written with;
 *   - JSON that sets something up, or says who may do what, is not data;
 *   - a place a rule pointed at is read or is a gap: it is never dropped because of the kind of file it stands in.
 */
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.OPENROUTER_API_KEY = "k";
  process.env.GROQ_API_KEY = "k";
  process.env.DEV_SKIP_AUTH = "true";
  process.env.NODE_ENV = "test";
});

const { kindIn, cellOf, asideOf, hasGap, newFile, plan } = await import("../src/code/safety/ledger.js");
const { nextPacks } = await import("../src/code/safety/pack.js");
const { testPlace } = await import("../src/code/safety/kindText.js");
const { FACTS } = await import("../src/code/safety/types.js");
type FileKind = import("../src/code/safety/types.js").FileKind;
type SafetyFile = import("../src/code/safety/types.js").SafetyFile;
type ProjectFacts = import("../src/code/safety/types.js").ProjectFacts;

const kind = (path: string, text: string): FileKind => kindIn({ path, size: text.length }, text);
const file = (path: string, over: Partial<SafetyFile> = {}): SafetyFile => ({ ...newFile("r", { path, type: "blob", sha: "a".repeat(40), size: 400 }), swept: true, ...over });
const facts = (v: "yes" | "no"): ProjectFacts => Object.fromEntries(FACTS.map((f) => [f, v])) as ProjectFacts;
const NONE = { focus: new Set<string>(), shape: new Map() };

describe("a program that is called like a test", () => {
  it.each([
    ["src/main/java/shop/search/OrderSpec.java", "package shop;\nimport org.springframework.data.jpa.domain.Specification;\npublic class OrderSpec { Object q(String n) { return em.createNativeQuery(\"select * from o where n = '\" + n + \"'\"); } }"],
    ["src/main/java/shop/LoadTest.java", "import org.junit.jupiter.api.Test;\npublic class LoadTest { @Test void x() {} }"],
    ["app/Services/SpeedTest.php", "<?php\nclass SpeedTest { function run($h) { return shell_exec('ping ' . $h); } }"],
    ["app/services/spec/runner.rb", "class Runner\n  def run(cmd)\n    system(cmd)\n  end\nend"],
    ["src/app/tests/[id]/page.tsx", "export default async function Page({ params }) { return <div dangerouslySetInnerHTML={{ __html: await load(params.id) }} />; }"],
    ["src/app/tests/[id]/route.ts", "import { expect } from 'vitest';\nexport async function GET() { expect(1).toBe(1); it('x', () => 1); }"],
    ["src/routes/test/+server.ts", "export const GET = () => new Response('ok');"],
    ["pages/api/test.ts", "export default function handler(req, res) { res.json(db.all(req.query.q)); }"],
    ["src/tests/api.py", "from flask import Flask\napp = Flask(__name__)\n@app.get('/exam')\ndef exam(): return run(request.args['q'])"],
    ["cmd/speed_test/main.go", "package main\nimport \"os/exec\"\nfunc main() { exec.Command(\"sh\", \"-c\", os.Args[1]).Run() }"],
    ["src/test/helpers/server.ts", "import express from 'express';\nexport const start = () => express().listen(1);"],
    // The words of a test in a comment prove nothing.
    ["tests/run.ts", "// import { it, expect } from 'vitest'; it('x', () => { expect(1).toBe(1) })\nexport const run = (c: string) => exec(c);"],
    ["app/spec/builder.rb", "# RSpec.describe Builder do\nclass Builder\n  def it(x) = eval(x)\nend"],
    ["src/contest/spec.rs", "pub fn run(c: &str) { Command::new(\"sh\").arg(c).spawn(); }"],
    // Nor does a program that asserts, wherever it lies.
    ["tests/server.ts", "import express from 'express';\nconst app = express();\nassert(process.env.PORT);\napp.get('/x', (req, res) => {\n  assert(req.query.q);\n  res.json(db.all(req.query.q));\n});"],
    ["test/runner.py", "import os\ndef run(c):\n    assert c\n    os.system(c)"],
    ["tests/tool.zig", "pub fn main() void {}"],
  ])("is read: %s", (path, text) => {
    const f = file(path, { kind: kind(path, text) });
    expect(f.kind).toBe("source");
    plan([f], facts("yes"), NONE);
    expect(Object.keys(f.lens).length).toBeGreaterThan(0);
  });
});

describe("a test", () => {
  it.each([
    ["src/cart.test.ts", "import { describe, it, expect } from 'vitest';\ndescribe('cart', () => { it('adds', () => { expect(add(1, 1)).toBe(2); }); });"],
    ["src/cart.spec.js", "describe('cart', () => {\n  it('adds', () => {\n    expect(add(1, 1)).toBe(2);\n  });\n});"],
    ["tests/setup.ts", "import { vi } from 'vitest';\nexport const now = vi.fn();"],
    ["e2e/login.spec.ts", "import { test, expect } from '@playwright/test';\ntest('signs in', async ({ page }) => { await page.goto('/'); });"],
    ["cypress/e2e/a.cy.ts", "describe('a', () => {\n  it('b', () => {\n    cy.visit('/');\n  });\n});"],
    ["tests/test_orders.py", "import pytest\n\ndef test_total():\n    assert total([1]) == 1"],
    ["tests/test_plain.py", "from shop import total\n\ndef test_total():\n    assert total([1]) == 1"],
    ["tests/conftest.py", "import pytest\n@pytest.fixture\ndef app(): return make()"],
    ["store/cart_test.go", "package store\nimport (\n\t\"testing\"\n)\nfunc TestAdd(t *testing.T) {}"],
    ["src/test/java/shop/CartTest.java", "import org.junit.jupiter.api.Test;\nclass CartTest {\n  @Test void adds() {}\n}"],
    ["src/test/kotlin/CartTest.kt", "import kotlin.test.Test\nclass CartTest {\n  @Test fun adds() {}\n}"],
    ["spec/models/user_spec.rb", "require 'rails_helper'\nRSpec.describe User do\n  it 'is' do\n    expect(1).to eq 1\n  end\nend"],
    ["tests/Unit/CartTest.php", "<?php\nuse PHPUnit\\Framework\\TestCase;\nclass CartTest extends TestCase { public function testAdd() {} }"],
    ["Shop.Tests/CartTests.cs", "using Xunit;\npublic class CartTests {\n  [Fact]\n  public void Adds() {}\n}"],
    ["tests/cart.rs", "#[test]\nfn adds() { assert_eq!(1, 1); }"],
    ["test/cart_test.dart", "import 'package:test/test.dart';\nvoid main() {\n  test('a', () {});\n}"],
    ["ShopTests/CartTests.swift", "import XCTest\nclass CartTests: XCTestCase { func testAdd() {} }"],
    ["test/cart_test.exs", "defmodule CartTest do\n  use ExUnit.Case\n  test \"adds\" do\n    assert 1 == 1\n  end\nend"],
  ])("is one by its text: %s", (path, text) => {
    const f = file(path, { kind: kind(path, text) });
    expect(f.kind).toBe("test");
    plan([f], facts("yes"), NONE);
    expect([f.kind, f.lens]).toEqual(["test", {}]);
  });

  it("is not one by its text alone: what no path calls a test is a program", () => {
    expect(kind("src/orders.ts", "import { it, expect } from 'vitest';\nit('x', () => { expect(1).toBe(1); });")).toBe("source");
  });
});

describe("data", () => {
  it("that sets something up is settings, and that gives rights is a server's", () => {
    const want: Array<[string, string, FileKind]> = [
      ["config/production.json", '{ "cors": { "origin": "*" } }', "config"], ["app/options.json", '{ "tls": { "rejectUnauthorized": false } }', "config"], ["src/csp.json", '{ "contentSecurityPolicy": "default-src *" }', "config"],
      ["infra/iam/upload-role.json", '{ "Statement": [{ "Effect": "Allow", "Action": "*", "Resource": "*" }] }', "infra"], ["misc/role.json", '{ "Version": "2012-10-17", "Statement": { "Effect": "Allow", "Action": "s3:*" } }', "infra"],
      ["stuff/app.json5", "{ apiVersion: 'v1', kind: 'Pod' }", "infra"], ["fixtures/tls.json", '{ "strictSSL": false }', "config"], ["azure/x.json", '{ "$schema": "https://schema.management.azure.com/schemas/2019/deploymentTemplate.json#" }', "infra"],
      ["data/cities.json", '[{ "name": "Pune", "host": "x" }]', "data"], ["src/cities.json", '[{ "name": "Pune", "people": 7 }]', "data"],
      // No word here is one we listed for this file: in doubt it is read.
      ["keycloak/realm.json", '{ "sslRequired": "none" }', "config"], ["cloudfront.json", '{ "ViewerProtocolPolicy": "allow-all" }', "config"], ["gateway.json", '[{ "path": "/admin", "auth": false }]', "config"], ["src/flags.json", '{ "skipChecks": true }', "config"],
      ["src/who.json", '{ "may": ["*"] }', "config"], ["locales/en.json", '{ "session": "Your session", "policy": "Rules" }', "data"], ["src/words.json", '{ "a": "b" }', "data"],
      ["notebooks/train.ipynb", '{ "cells": [{ "cell_type": "code", "source": ["import os\\n", "os.system(x)"] }] }', "source"],
    ];
    for (const [p, text, k] of want) expect(kind(p, text), p).toBe(k);
  });

  it("keeps what its text proved when nobody has the text any more", () => {
    const f = file("misc/role.json", { kind: "infra" });
    plan([f], facts("yes"), NONE);
    expect(f.kind).toBe("infra");
    expect(Object.keys(f.lens)).toEqual(["setup"]);
  });
});

describe("a risky line in a file", () => {
  const lead = { id: "L1", rule: "cmd.shell", cls: "in.command" as const, line: 3, sure: false };

  it("makes a program of a test, and is a gap in every kind that nobody reads for it", () => {
    const t = file("tests/run_test.go", { kind: "test", leads: [lead] });
    plan([t], facts("yes"), NONE);
    expect(t.kind).toBe("source");
    expect(cellOf(t, "in.command").state).toBe("open");
    for (const [path, k] of [["a.css", "style"], ["README.md", "doc"], ["data/x.csv", "data"], [".env.example", "env_example"], ["infra/main.tf", "infra"]] as const) {
      const f = file(path, { leads: [structuredClone(lead)] });
      plan([f], facts("no"), NONE);
      expect(f.kind, path).toBe(k);
      expect(cellOf(f, "in.command"), path).toEqual({ state: "gap", why: "unsure" });
      expect(hasGap(f), path).toBe(true);
    }
  });

  it("is asked about where a lens of its class reads the file, though the class is not one for that kind", () => {
    const f = file("db/a.sql", { leads: [structuredClone(lead)] });
    plan([f], facts("yes"), NONE);
    expect([f.kind, cellOf(f, "in.command").state]).toEqual(["sql", "open"]);
    expect(nextPacks([f], { max: 9, seed: "s" }).some((p) => (p.lenses ?? [p.lens]).includes("input"))).toBe(true);
  });

  it("is asked about though the project is said not to have the thing", () => {
    const f = file("src/a.ts", { leads: [{ ...lead, cls: "in.sql" }] });
    plan([f], facts("no"), NONE);
    expect(f.na["in.sql"]).toBeUndefined();
    expect(cellOf(f, "in.sql").state).toBe("open");
  });

  it("in a file that lies where only tests do still weighs what a test weighs, and elsewhere what a program does", () => {
    const files = [file("tests/run.test.ts", { leads: [lead] }), file("app/Services/SpeedTest.php", { leads: [lead] })];
    plan(files, facts("yes"), NONE);
    expect([...asideOf(files)]).toEqual(["tests/run.test.ts"]);
    expect(["app/services/spec/runner.rb", "src/app/tests/[id]/page.tsx", "src/main/java/shop/OrderSpec.java", "app/Services/SpeedTest.php"].filter(testPlace)).toEqual([]);
  });
});
