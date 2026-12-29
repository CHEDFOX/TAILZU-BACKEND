# Prices: what they are, what they leave us, and how to change them

## Today (December 2026)

| | Lite | Elite |
|---|---|---|
| App stores, and the web abroad | $50 a month | $500 a month |
| The web in India (Razorpay, tax included) | ₹5,000 | ₹50,000 |
| A month holds, at our real cost | $35 (11 times Free) | $450 (150 times Free) |

Free's month is $3 of real cost, and 800 spoken words. Someone on Free who uses all of it costs us $3.17.

## What is left after the fees, if someone uses

| Paid through | Lite, half | Lite, all | Elite, half | Elite, all |
|---|---|---|---|---|
| App Store or Google Play, 15% | $24.04 | $5.58 | $187.63 | **−$49.75** |
| App Store, 30% | $16.54 | **−$1.92** | $112.63 | **−$124.75** |
| Our web page, abroad | $29.77 | $11.31 | $244.93 | $7.55 |
| Our web page, India | $26.12 | $7.66 | $208.44 | **−$28.94** |

**Elite loses money on whoever uses it fully**, nearly everywhere it is sold. Its month is 90% of its price, and the stores keep 15 to 30%. The heaviest
users are the ones who buy the biggest plan, so this is not a rare case.

The App Store takes 30% in a subscription's first year unless we are in its Small Business Program (15%, under $1 million a year). Check in App Store Connect that we
have joined: it is free, and worth $7.50 a month on each Lite and $75 on each Elite.

Try any price, with today's settings:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && docker compose exec -T backend node dist/tulmi/scripts/plan-maths.js'
```

Or your own. After each plan's name: its price in dollars, its month in dollars of real cost, India's price:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && docker compose exec -T backend node dist/tulmi/scripts/plan-maths.js lite 20 12 1799 elite 100 60 8999'
```

## What others ask

As reported in 2025 and 2026; look at their own pages before deciding.

| | A month |
|---|---|
| ChatGPT Go, Google AI Plus, Wispr Flow (India) | about ₹400 |
| ChatGPT Plus, Google AI Pro (India) | ₹1,999, ₹1,950 |
| Claude Pro | $20 |
| Claude Max, both sizes | $100, $200 |
| Google AI Ultra, both sizes (India) | ₹6,500, ₹19,500 |
| ChatGPT Pro (India) | ₹19,900 |

So Lite is about two and a half times the usual first plan, and Elite is above every one of these.

## Three ways to go

Nothing here is switched on. Each is a set of numbers to say yes to.

**1. Only stop the loss.** Prices stay. Elite's month goes from $450 to $300: 100 times Free, and $108.50 left in the stores even from someone who uses it all.
It is one setting, and the site, the app and the pay page say "100 times" by themselves:

```bash
ssh root@91.108.104.168 'cd ~/tulmi && ./deploy/set-env.sh USAGE_ELITE_STRETCHES_USD=60,60,60,60,60 && ./deploy/ship.sh'
```

**2. Ask what others ask.** Lite $20 and ₹1,799 with a $12 month (4 times Free). Elite $100 and ₹8,999 with a $60 month (20 times Free). Nobody is a loss,
even at 30%: Lite leaves $1.34 to $6.63 when it is all used, Elite $6.70 to $33.16. Each person gets less, and many more can say yes.

**3. A small plan as well.** ₹399 with a $3 month. That is what Free holds today, so Free would have to shrink first (to $1, say). It also needs a third plan built in
the app, both stores and the server. Worth it only once 2 has been tried.

Do 1 now, whatever else you choose: it is the one that costs money every month it waits. If you go for 2, do it in place of 1.

## Changing a price

A month's size belongs to the plan, not to the price somebody pays. Make a month smaller and it is smaller for everyone on that plan, from that day. If people
are already paying, write to them first.

1. **App Store Connect** and **Google Play Console**: the new price on `TAILZU_MONT` (Lite) and `x0_elite_monthly` (Elite). Lower: Apple moves everyone to it at
   their next renewal, and it can't be taken back. Higher: choose to keep the old price for the people already paying, or Apple asks each of them to agree.
2. **The words**: `price` in `PAYWALL_CONFIG` (`tulmi/src/experience/phone/paywall.ts`). The site, the FAQ and the search data read it from there. The phone shows
   the store's own price once it answers.
3. **The web**: Razorpay's plans can't be edited, so a new price is a new set of plans. Look first with `--dry-run`, then run it without:

   ```bash
   ssh root@91.108.104.168 'cd ~/tulmi && docker compose exec -T backend node - --dry-run --in-lite 1799 --in-elite 8999 --world-lite 20 --world-elite 100 < tulmi/scripts/razorpay-plans.mjs'
   ```

   It prints a `RAZORPAY_PLANS=` line. Put the whole line in with `./deploy/set-env.sh`. The new plans are first in it, and those are sold. **Keep the old ones after
   them**: the people already on them stay at their old price, and the server knows their plan by it. To move someone to the new price, cancel their old
   subscription in Razorpay, and they subscribe again when it ends.
4. **The month**: `USAGE_LITE_STRETCHES_USD` and `USAGE_ELITE_STRETCHES_USD`, five amounts that add up to it.
5. Deploy, then read x0bot.com/pricing and x0bot.com/pay.

## What the words may say

Only what the server does. Every plan gets all of X0; a plan is a bigger month, and its chats go first when the server is busy (dictation has no queue). No plan is
unlimited, and neither is Free: while `FREE_FOR_ALL` is on, everyone has Lite's month. How many times bigger a plan is comes from the settings above
(`timesFree`), never typed by hand. `tests/pricing.test.ts` holds this.

## Where the numbers are from

The stores' 15% and 30%: RevenueCat's guide and Apple's Small Business page. Razorpay: 2% in India and 3% on cards from abroad, plus 18% tax on the fee; one of its posts adds
0.9% for subscriptions and another says it is included, so look at your own bill. India's GST is 18%, inside the price. OpenRouter adds 5.5% to the credit we buy.
₹92.4 to a dollar. They are in `tulmi/src/you/planMaths.ts`, each in one place.
