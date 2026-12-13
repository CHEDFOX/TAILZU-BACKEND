# Consumer apps over MCP

The way into a consumer service is the company's **own MCP server**, signed in to as the person. That means connected apps (`tulmi/src/connectors/`), not reading the company's web pages in our browser.

The browser path (the App-environment, [sites.md](sites.md)) stays for sites with no server of their own. It is not what we build on:
- a site can change its pages or refuse a browser at any time;
- the session it keeps is hard to share safely;
- it works only as well as a model reads a page.

An MCP server is the company's own contract: exact fields, a revocable OAuth token, and tools it keeps working.

## What is in the catalog

Each one is in `catalog.ts` `CONSUMER_APPS`. Facts were read from the company's own docs and probed live on 2026-12-13. The probe was an `initialize`, its 401, and the OAuth metadata. Nobody signed in and no client was registered.

Every one registers a client by itself (dynamic client registration, or a client metadata document), which `oauth.ts` already drives. What stands in the way is the company: most accept sign-ins only to callbacks on their own list.

| App | Server | Does | What it needs before we switch it on |
|---|---|---|---|
| Swiggy (food) | `mcp.swiggy.com/food` | search, cart, order, track | Builders Club access + our callback on Swiggy's list (builders@swiggy.in) |
| Swiggy Instamart | `mcp.swiggy.com/im` | groceries: search, cart, order | same sign-in as Swiggy |
| Swiggy Dineout | `mcp.swiggy.com/dineout` | table booking | same |
| Swiggy Scenes | `mcp.swiggy.com/scenes` | events, tickets | same |
| Zepto | `mcp.zepto.co.in/mcp` | groceries: search, cart, order | our callback on its list (an issue on github.com/zeptonow/mcp) |
| Zomato | `mcp-server.zomato.com/mcp` | search, cart, checkout, track | **a written yes**: its README says no third-party apps for now |
| Zerodha Kite | `mcp.kite.trade/mcp` | portfolio, orders, quotes (reads only) | a live try; signs in again each day (no refresh token) |
| Upstox | `mcp.upstox.com/mcp` | portfolio (reads only) | a live try; daily sign-in |
| Dhan | `mcp.dhan.co/mcp` | portfolio, quotes, places orders | a live try from our servers (it refused a US address) |
| Turkish Airlines | `mcp-app.turkishtechlab.com/mcp` | flights, your bookings, baggage, upgrades | a live try (registration and client documents both offered) |
| Wise | `mcp.wise.com/mcp` | balances, recipients, rates, quotes (reads only) | a live try with our client document; Wise may allow only clients it knows |
| Coinbase | `agents.coinbase.com/mcp` | portfolio, prices, trades | Coinbase's allowlist (asked on its Discord) |
| Robinhood | `agent.robinhood.com/mcp/trading` | positions, quotes, trades (US) | Robinhood support to add our client |

**To switch one on:** get the company's yes, then put its id in `CONNECTORS_ENABLED_IDS` (with `CONNECTORS=true`) and do one full sign-in. The callback to register with each company is `CONNECTOR_REDIRECT_URL` (`https://api.x0bot.com/v1/connectors/callback`). Our client document is served at `/oauth/client-metadata.json`.

## Money

These are the first apps whose tools spend: an order placed, a table or a ticket booked, a trade. `risk.ts` reads these as `pay`, whatever the server's annotations say, and a `pay` tool asks the person every time. That covers:
- placing, confirming, changing or calling off an order, a checkout or a trade;
- `checkout` itself;
- booking a table, ticket, seat, flight, room or event.

Looking at one (`get_order`, `list_trades`) is still a read. A cart, a calendar booking or a support ticket is not money.

## Routing

`intent.ts` knows each app by name. Swiggy, Instamart, Dineout and Zepto are matched as written. Words that are also ordinary words only count when said as the app: "on wise", "dhan app", "robinhood portfolio".

Three new jobs pick an app when none is named:

| Job | Example | Apps, in order |
|---|---|---|
| food | "order biryani", "where's my food" | Swiggy, then Zomato |
| groceries | "order milk and eggs" | Instamart, then Zepto |
| portfolio | "how is my portfolio doing" | the read-only brokers first, then the ones that trade |

A food order used to go to an Amazon search. A shop is where money was spent, never where a note goes: "spent 450 on Zepto, add it to the sheet" goes to the sheet.

## The App-environment

`sites/apps.ts` links a directory site to its company's app:
- swiggy.com → Swiggy
- zomato.com → Zomato
- zeptonow.com → Zepto
- turkishairlines.com → Turkish Airlines
- wise.com → Wise

While that app is switched on, **Add** on the site opens the app's own connect screen (Connected apps), not the browser sign-in. The search answer carries `app` for such a row. Until then the site keeps its browser sign-in.

## Looked at and left out (2026-12-13)

- **Servers made for one assistant.** Using these would be passing ourselves off as that assistant: Uber rides (`mcp.uber.com/claude/...`), Uber Eats (`/eats-claude/`), Booking.com's consumer connector (Claude's affiliate id in the path), Tripadvisor (a client-specific path), Spotify (a "pilot" gateway; it needs our own Spotify client).
- **Public search with no account.** These belong with the everyday tools (`src/everyday/`, like Kiwi.com and trivago), a separate step:
  - Ticketmaster (`partner-mcp.ticketmaster.com/mcp`);
  - Viator (`exp-app-mcp.prod.ep.viator.com/mcp`);
  - Shopify's global catalog (`catalog.shopify.com/api/ucp/mcp`);
  - Glovo; lastminute.com; Google Maps tools (paid, API key).
- **Shop MCP (Shopify's shopper account: orders, Shop Pay).** It needs MCP protocol 2026-07-28. Our SDK (1.32.1) speaks up to 2025-11-25.
- **Partner or corporate only.** DoorDash ("not … consumer-facing products"), Instacart's shopping server, Resy, Expedia's trips sign-in, Booking.com's partner server (needs an affiliate deal; the best way to Booking.com), GetYourGuide (IP allowlist), Revolut X.
- **No public docs, though a server answers.** Groww, BigBasket, Cleartrip, District, MakeMyTrip. Ask each company before cataloguing.
- **Merchant or developer servers, not for shoppers.** Razorpay, Paytm, PayPal, Stripe, Shiprocket, AfterShip, Plaid, Mercado Libre.
- **None found.** Flipkart, Myntra, Amazon, Blinkit, BookMyShow, IRCTC, redBus, Ola, Rapido, PhonePe, CRED, Airbnb, Agoda, Skyscanner, Lyft, Grab, Netflix, and most airlines. Several of these have a ChatGPT app only, which no other client can reach.
