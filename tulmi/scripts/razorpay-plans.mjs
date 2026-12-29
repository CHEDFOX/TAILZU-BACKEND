/**
 * Create X0 Bot's Razorpay plans, Lite and Elite (both monthly), once, and print the RAZORPAY_PLANS line.
 *
 * Plans are made here and never by hand, so the names, periods, currencies
 * and the line the server reads cannot drift apart. Run inside the backend
 * container, which already holds the keys (nothing here prints them):
 *
 *   cd ~/tulmi
 *   docker compose exec -T backend node - --dry-run \
 *     --in-lite 5000 --in-elite 50000 --world-lite 50 --world-elite 500 \
 *     < tulmi/scripts/razorpay-plans.mjs
 *
 * Prices are in rupees for IN and US dollars for world, as you want them on
 * the pay page (50 and 500 are the app stores' prices; 5000 and 50000 are India's, in rupees). Drop --dry-run to create them. Either market can be left out
 * (give neither of its prices). Then put the printed line in tulmi/.env and
 * restart the backend.
 *
 * Test keys (rzp_test_) make test plans; live keys make live ones. Plans are
 * separate in each mode, so run it again after switching to live keys.
 * A NEW PRICE is a new set of plans: Razorpay plans cannot be edited or deleted. Run it with the new prices; the line it prints has the new
 * plans first (those are sold) and every plan there was after them. Keep them all: the people already paying stay on their old plan, at their
 * old price, and the server knows them by it (docs/pricing.md).
 */
const MARKETS = [
  { market: "IN", currency: "INR" },
  { market: "world", currency: "USD" },
];
const PERIODS = [
  { period: "lite", razorpay: "monthly", name: "X0 Bot Lite", description: "Billed monthly" },
  { period: "elite", razorpay: "monthly", name: "X0 Bot Elite", description: "Billed monthly" },
];

function args() {
  const out = { dryRun: false, prices: {} };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") { out.dryRun = true; continue; }
    const m = /^--(in|world)-(lite|elite)$/.exec(a);
    if (!m) throw new Error(`unknown argument ${a}`);
    const v = Number(argv[++i]);
    if (!Number.isFinite(v) || v < 1) throw new Error(`${a} needs a price of at least 1, got ${argv[i]}`);
    out.prices[`${m[1] === "in" ? "IN" : "world"}:${m[2]}`] = v;
  }
  return out;
}

async function main() {
  const { dryRun, prices } = args();
  const keyId = String(process.env.RAZORPAY_KEY_ID ?? "");
  const secret = String(process.env.RAZORPAY_KEY_SECRET ?? "");
  if (!/^rzp_(live|test)_[A-Za-z0-9]+$/.test(keyId) || !secret) {
    throw new Error("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set in this container");
  }
  const plans = [];
  for (const { market, currency } of MARKETS) {
    const want = PERIODS.map((p) => prices[`${market}:${p.period}`]);
    if (want.every((v) => v === undefined)) continue;
    if (want.some((v) => v === undefined)) throw new Error(`${market} needs both --${market.toLowerCase()}-lite and --${market.toLowerCase()}-elite`);
    PERIODS.forEach((p, i) => plans.push({ market, currency, ...p, amount: Math.round(want[i] * 100) }));
  }
  if (!plans.length) throw new Error("no prices given: see the usage at the top of this script");

  console.log(`${keyId.startsWith("rzp_test_") ? "TEST" : "LIVE"} mode, ${dryRun ? "dry run" : "creating"}:`);
  for (const p of plans) console.log(`  ${p.market.padEnd(5)} ${p.period.padEnd(7)} ${p.name}  ${p.currency} ${(p.amount / 100).toFixed(2)}`);
  if (dryRun) { console.log("\nNothing created. Run again without --dry-run."); return; }

  const auth = `Basic ${Buffer.from(`${keyId}:${secret}`).toString("base64")}`;
  const made = [];
  for (const p of plans) {
    const res = await fetch("https://api.razorpay.com/v1/plans", {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        period: p.razorpay,
        interval: 1,
        item: { name: p.name, amount: p.amount, currency: p.currency, description: p.description },
        notes: { app: "x0bot", market: p.market, plan: p.period },
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !/^plan_/.test(String(json.id ?? ""))) {
      const why = json?.error?.description ?? res.statusText;
      throw new Error(`Razorpay refused ${p.market} ${p.period}: ${why}` +
        (made.length ? `\nAlready created: ${made.join(",")}` : ""));
    }
    made.push(`${p.market}:${p.period}:${json.id}`);
    console.log(`  created ${json.id}`);
  }
  const old = String(process.env.RAZORPAY_PLANS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  console.log(`\nPut this line in tulmi/.env, then restart the backend:\n\nRAZORPAY_PLANS=${[...made, ...old].join(",")}\n`);
  if (old.length) console.log("The new plans are first: those are sold. The ones after them stay for the people already on them, and for a market you gave no price for.\n");
}

main().catch((err) => { console.error(`\n${err.message}`); process.exit(1); });
