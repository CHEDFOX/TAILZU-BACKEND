/**
 * THE WAY INTO A SITE, ON REAL PAGES (src/sites/phone.ts, signInWords.ts): what the phone and the window are told a page is, and how the site's
 * own sign-in is found. In a real browser, with the apps' own rule for "they are in": a sign-in was on screen, and two looks running it is not.
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => { process.env.CLOUD_BROWSER = "true"; process.env.CONNECTOR_TOKEN_KEY ||= "a".repeat(64); });
const { FIND_LOGIN, PAGE_SHAPE, READ_PAGE, pageShape, signInNote } = await import("../src/sites/phone.js");
const { LOOK } = await import("../src/sites/act/page.js");

const SITE = "shop.example.com";

it("no script is over what a phone runs: it draws nothing at all for one that is (TAILZU-FRONTEND siteViewCore.ts MAX_SCRIPT)", () => {
  for (const s of [PAGE_SHAPE, pageShape("a-very-long-name-of-a-site.example.co.in", { fresh: true }), FIND_LOGIN, READ_PAGE, LOOK]) expect(s.length).toBeLessThan(19_000);
});

describe("what the last look says beside the address", () => {
  const url = (v: unknown, at = "https://www.shop.example.com/home?x=1") => `${at}#x0=${encodeURIComponent(JSON.stringify(v))}`;
  it("where the sign-in was, and the name the page greets them by", () => {
    expect(signInNote(url({ i: "/account/login", w: "Rahul" }), SITE)).toEqual({ signIn: "https://www.shop.example.com/account/login", who: "Rahul" });
  });
  it("nothing that is not plainly a sign-in's own address on this site", () => {
    for (const i of ["/orders", "/login/9876543210", "/login/ab12cd34ef56ab", "//evil.net/login", "/login?next=https://evil.net", "/logout", 7]) expect(signInNote(url({ i }), SITE), String(i)).toEqual({});
    expect(signInNote(url({ i: "/login" }, "https://evil.net/x"), SITE)).toEqual({});
    for (const u of [undefined, "", "https://shop.example.com/#x0=%7Bbad", "https://shop.example.com/#x0=null"]) expect(signInNote(u, SITE)).toEqual({});
  });
  it("a name is only letters", () => expect(signInNote(url({ w: "Rahul <script>1</script>" }), SITE).who).toBe("Rahul scriptscript"));
});

function playwright(): { chromium: { launch(o?: unknown): Promise<any> } } | null {
  try { return createRequire(import.meta.url)("playwright"); } catch { return null; }
}

describe.skipIf(!playwright())("on a real page", () => {
  let browser: any, tab: any, html = "";
  /** A fresh view of the app, as the phone's (it takes two looks of its own) or the window's (it takes the first answer). */
  const open = async (phone = true) => {
    await tab?.context().close();
    tab = await (await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
    if (phone) await tab.addInitScript("window.ReactNativeWebView = { postMessage() {} }");
    await tab.route("**/*", (r: any) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html><meta charset="utf-8"><title>Shop</title><body>${html}</body>` }));
  };
  const at = async (page: string, path = "/") => { html = page; await tab.goto(`https://${SITE}${path}`); };
  const look = (shape = pageShape(SITE)): Promise<any> => tab.evaluate(shape);
  const find = (): Promise<{ clicked: string | null }> => tab.evaluate(FIND_LOGIN);
  /** The phone's own rule (siteViewCore.ts signInStep): through once two looks running show neither a sign-in nor a way to one. */
  const through = async (): Promise<boolean> => { for (let i = 0; i < 2; i++) { const s = await look(); if (!s || s.signIn || s.loginLink) return false; } return true; };
  const NUMBER = `<input type="tel" placeholder="Mobile number"><button>Continue</button>`;
  const HOME = `<header><h2>Hi, Rahul</h2>${Array.from({ length: 12 }, (_, i) => `<a href="/c/${i}">Aisle ${i}</a> `).join("")}</header><p>${"Fresh things for today. ".repeat(40)}</p>`;
  const digits = (type: string) => Array(6).fill(`<input type="${type}" maxlength="1" style="width:30px">`).join("");

  beforeAll(async () => { browser = await playwright()!.chromium.launch(); });
  afterAll(async () => { await browser?.close(); });

  it("a check for people is theirs to pass; one signed in to already says so; and neither is said of a page that only mentions it", async () => {
    await open();
    for (const p of ["<h1>shop.example.com</h1><p>Verify you are human by completing the action below.</p>", "<p>Just a moment...</p>", "<p>Press &amp; Hold to confirm you are a human (and not a bot).</p>"]) { await at(p); expect(await look(), p).toMatchObject({ wall: true, signIn: false, inside: false }); }
    await at(`<p>Fresh things.</p><footer>This site is protected by reCAPTCHA and the Google Privacy Policy applies.</footer>`); expect(await look()).toMatchObject({ wall: false, inside: false });
    await at(`${HOME}<a href="/logout">Log out</a>`); expect(await look()).toMatchObject({ inside: true, signIn: false });
    // Another account is being added: being in as the first one is not being through.
    await open(); await at(`${HOME}<a href="/logout">Log out</a>`); expect((await look(pageShape(SITE, { fresh: true })))?.inside).toBeFalsy();
    await open(); await at(`${HOME}<a href="/login">Log in</a>`); expect(await look()).toMatchObject({ inside: false, loginLink: true });
  });

  it("something written about signing in is not pressed, nor taken for a sign-in", async () => {
    await open(); await at(`${HOME}<a href="/blog/a-login-bug/">A login bug</a>`);
    expect((await find()).clicked).toBeNull();
    await open(); await at(`<h1>A login bug</h1><input placeholder="Your comment"><button>Post</button>`, "/blog/a-login-bug/");
    expect(await look()).toMatchObject({ signIn: false });
  });

  it("a code page is still the sign-in, whatever its boxes and its button are called", async () => {
    const pages = [
      `${digits("tel")}<button>Verify OTP</button>`, `${digits("tel")}<button>Verify &amp; Continue</button>`, `<p>We sent you something</p>${digits("tel")}`, `${digits("text")}<button>Go</button>`,
      `<input placeholder="Enter OTP"><button>Login</button>`, `<input placeholder="6-digit code"><button>Submit code</button>`, `<input inputmode="numeric" maxlength="6"><button>OK</button>`,
      `<h1>Approve the sign-in</h1><p>Open your app and tap Yes</p>`, `<p>Check your email for a magic link</p>`, `${digits("tel")}<a href="/logout">Not you? Log out</a>`, `<div>.</div>`,
    ];
    for (const p of pages) for (const path of ["/", "/login"]) {
      await open(); await at(NUMBER, path); expect((await look()).signIn).toBe(true);
      await at(p, path); expect(await through(), `${path} ${p.slice(-60)}`).toBe(false);
    }
  }, 60_000);

  it("they are in once the site is the site again, and it says where the sign-in was and who they are", async () => {
    await open(); await at(NUMBER, "/account/login"); await look();
    await at(HOME, "/home"); expect(await through()).toBe(true);
    const { url } = await look();
    expect(signInNote(url, SITE)).toEqual({ signIn: `https://${SITE}/account/login`, who: "Rahul" });
    // The page they landed on may have a key of theirs in its address: none of it is told.
    await at(HOME, "/u/991/home?token=SECRET123"); expect((await look()).url).toMatch(/^https:\/\/shop\.example\.com\/#x0=/); expect(JSON.stringify(await look())).not.toMatch(/SECRET123|991/);
    // An offer code, a newsletter, a postal code and a recharge on a page with them in are none of them a sign-in.
    for (const more of [`<input placeholder="Enter pincode" maxlength="6" inputmode="numeric"><button>Submit</button>`, `<input placeholder="Coupon code"><button>Apply</button>`,
      `<footer><input type="email" placeholder="Email"><button>Submit</button></footer>`, `<form><p>Subscribe to our newsletter</p><input type="email"><button>Submit</button></form>`,
      `<input type="tel" placeholder="Mobile number"><button>Proceed to Recharge</button>`]) { await at(HOME + more, "/home"); expect(await through(), more).toBe(true); }
  }, 30_000);

  it("a sign-in they closed is not a sign-in", async () => {
    for (const l of ["Login / Register", "लॉग इन करें", `Anmelden`]) { await open(); await at(NUMBER); await look(); await at(`${HOME}<a href="#x">${l}</a>`); expect(await through(), l).toBe(false); }
    await open(); await at(NUMBER); await look(); await at(`${HOME}<a href="/account/login">Mein Bereich</a>`); expect(await through()).toBe(false);
  }, 30_000);

  it("a box drawn see-through under its own label is there; one nobody can see is not", async () => {
    await open(); await at(`<label style="display:block;position:relative;width:300px;height:50px"><div style="opacity:0;position:absolute;inset:0"><input autocomplete="tel-national" style="width:300px;height:50px"></div><div style="padding:15px">Phone number or email</div></label><button>Continue</button>`, "/login");
    expect((await look()).signIn).toBe(true);
    await at(`${HOME}<div style="opacity:0;position:fixed;top:-500px"><input type="password"></div>`); expect((await look()).signIn).toBe(false);
  });

  it("a sign-in as the big apps really draw it: a button that is only a box, a long name for a code, boxes in boxes, a page in a page", async () => {
    const deep = (inner: string): string => Array(12).fill("<div>").join("") + inner + Array(12).fill("</div>").join("");
    const shop = Array.from({ length: 20 }, (_, i) => `<a href="/c/${i}">Aisle ${i}</a> `).join("");
    const pages: Record<string, string> = {
      ola: `<p>Enter your mobile number</p><p>A 4-digit OTP will be sent on SMS</p><input type="tel"><div style="cursor:pointer">Next</div>`,
      pizzaHut: `<h1>Hello</h1><label>Mobile number <input type="tel" name="phone"></label><button disabled>Send One Time Password (OTP)</button>`,
      urbanCompany: `${shop}<section><h2>Enter your phone number</h2><p>We'll send you a text with a verification code.</p>${deep(`<input type="tel" placeholder="Enter your phone number">`)}${deep("<button disabled>Continue</button>")}</section>`,
      ixigo: `${shop}<section><p>Log in to ixigo</p>${deep(`<input placeholder="Enter Mobile Number">`)}${deep("<button>Continue</button>")}</section>`,
      ixigoAsItIs: `${shop}<section><p>Log in to ixigo</p><div class="login-form"><div><div><div><div><div><div><input placeholder="Enter Mobile Number"></div></div></div></div></div></div><button disabled>Continue</button></div></section>`,
      noBroker: `${shop}<div><p>Login/Sign up</p><p>Enter phone to continue</p><input type="tel" placeholder="Enter Mobile Number"><button>Continue</button><p>By clicking Continue, you agree to subscribe to NoBroker services.</p></div>`,
      magicpin: `${shop}<div><p>Please enter your mobile number</p><div style="color:#ccc">Send OTP</div>${[1, 2, 3, 4, 5].map((d) => `<div style="cursor:pointer">${d}</div>`).join("")}</div>`,
      apple: `<h1>Your account</h1><iframe src="https://idmsa.shop.example.com/appleauth/auth/signin" width="390" height="400"></iframe>`,
    };
    for (const [name, p] of Object.entries(pages)) { await open(); await at(p); expect((await look()).signIn, name).toBe(true); }
    // Groww's: no box at all, and the button a box that takes a tap.
    await open();
    await at(`<h1>Finance for all</h1><div style="cursor:pointer">Continue with Google</div>`, "/login");
    expect((await look()).signIn).toBe(true);
  });

  it("a page that only has a box for a number or a mail is not a sign-in", async () => {
    const deep = (inner: string): string => Array(12).fill("<div>").join("") + inner + Array(12).fill("</div>").join("");
    const pages: Record<string, string> = {
      recharge: `<section><h2>Recharge or pay your bill</h2>${deep(`<input type="tel" placeholder="Mobile number">`)}${deep("<button>Proceed</button>")}</section>`,
      newsletter: `<div><p>Our newsletter, by mail. By continuing you agree.</p><input type="email" placeholder="Email"><button>Submit</button></div>`,
      theApp: `<section><p>Get the app: we text you a link. One-time link.</p>${deep(`<input type="tel" placeholder="Mobile number">`)}${deep("<button>Continue</button>")}</section>`,
      codes: `<div><p>Get the best price. Send code to a friend.</p><button>Get code</button></div>`,
      farApart: `<section>${deep(`<input type="tel" placeholder="Mobile number">`)}<p>${"Fresh things for today. ".repeat(80)}</p>${deep("<button>Continue</button>")}</section>`,
      google: `<h1>Fresh things</h1><iframe src="https://accounts.google.com/gsi/iframe/select" width="390" height="300"></iframe>`,
    };
    for (const [name, p] of Object.entries(pages)) { await open(); await at(p); expect((await look()).signIn, name).toBe(false); }
  });

  it("goes past 'get our app', takes the little person at the top for the way in, and a clinic's other door only when there is no better", async () => {
    await open();
    await at(`<div id="s" style="position:fixed;inset:0;background:#fff"><button>Download app now</button><p onclick="document.getElementById('s').remove()">Continue on Web</p></div><button onclick="document.title='in'">Login</button>`);
    expect(await find()).toEqual({ clicked: "Continue on Web" });
    await vi.waitFor(async () => expect(await tab.title()).toBe("in"), { timeout: 5_000, interval: 300 });
    await at(`<a href="/int" onclick="return false">International Patients Login</a><button class="ProfileIcon" onclick="document.title='mine'"><svg width="24" height="24"></svg></button>`);
    await find();
    expect(await tab.title()).toBe("mine");
    await at(`<a href="/int" onclick="return false">International Patients Login</a>`);
    expect(await find()).toEqual({ clicked: "International Patients Login" });
    // Apollo's: the person at the top is a plain box that takes a tap, and says so only to a screen reader. The tap goes to the innermost.
    await at(`<a href="/int" onclick="return false">International Patients Login</a><ul><li style="cursor:pointer"><div title="Login/SignUp" style="cursor:pointer" onclick="document.title='box'"><span style="display:inline-block;width:24px;height:24px"></span><p style="display:none">Login</p></div></li></ul>`);
    await find();
    expect(await tab.title()).toBe("box");
    // A seller's and an agent's are nobody's who shops there.
    await at(`<a href="/seller/login">Seller login</a><a href="/agency-login">Agency login</a>`);
    expect(await find()).toEqual({ clicked: null });
  });

  it("another company's page is the way in, never the site with them in", async () => {
    await open(); html = "<h1>Pick an account</h1>"; await tab.goto("https://sso.other.example.net/x"); expect((await look()).signIn).toBe(true);
    await at(`<h1>Acme</h1><button>Continue with Google</button><button>Continue with SSO</button>`); expect((await look()).signIn).toBe(true);
    expect((await find()).clicked).toBeNull();
  });

  it("finds the site's own sign-in in its own words, and never presses another company's or a sign-out", async () => {
    await open();
    for (const l of ["Sign in ›", "Login/Signup", "Member Login", "Hello, sign in", "Iniciar sesión", "ログイン", "تسجيل الدخول", "லாகின் / உள்நுழைக"]) { await at(`<a href="#x">${l}</a>`); expect((await find()).clicked, l).toBeTruthy(); expect((await look()).loginLink, l).toBe(true); }
    for (const l of ["Login history", "Trouble signing in? Help", "Sign out", "Blogs in Hindi", "Catalog in PDF", "Design inspiration"]) { await at(`<a href="#x">${l}</a>`); expect((await find()).clicked, l).toBeNull(); expect((await look()).loginLink, l).toBe(false); }
  }, 30_000);

  it("a sign-in in a closed menu is opened by its own address; with none, the menu is opened and it is pressed there", async () => {
    await open(); await at(`<p>Shop</p><nav style="display:none"><a href="/user/signin">Sign in or create account</a></nav>`);
    expect((await find()).clicked).toContain("Sign in"); await tab.waitForURL("**/user/signin");
    await at(`<button aria-label="Open menu" onclick="setTimeout(function(){document.getElementById('m').innerHTML='<button onclick=&quot;window.went=1&quot;>Log in</button>'},200)">≡</button><div id="m"></div>`);
    expect((await find()).clicked).toBeTruthy(); await tab.waitForTimeout(1000); expect(await tab.evaluate("window.went")).toBe(1);
    // A link in a menu to somebody else's site is not this site's sign-in.
    await at(`<nav style="display:none"><a href="https://evil.net/login">Login</a></nav>`); expect((await find()).clicked).toBeNull();
  });

  it("the window, which takes the first answer, is given it only on the second look, and none while a press is on its way", async () => {
    await open(false); await at(NUMBER, "/login"); await look(); await at(HOME, "/home");
    expect(await look()).toBeNull(); expect(await look()).toMatchObject({ signIn: false, loginLink: false });
    await open(false); await at(`<a href="#x">Sign in</a>`); expect((await look()).loginLink).toBe(true); await find(); expect(await look()).toBeNull();
  });

  it("goes on by itself: a page drawn late, a press too early, and an account page with the way in on it", async () => {
    const asks = async (ms = 9000) => { const end = Date.now() + ms; while (Date.now() < end) { if ((await look()).signIn) return true; await tab.waitForTimeout(200); } return false; };
    const FORM = "document.body.innerHTML = '<input type=password><button>Go</button>'";
    await open(); await at(`<p>Loading</p><script>setTimeout(() => { document.body.innerHTML = '<button>Sign in</button>'; document.querySelector('button').onclick = () => { ${FORM.replaceAll("'", '"').replace('"<', "'<").replace('>"', ">'")} } }, 1500)</script>`);
    expect((await find()).clicked).toBeNull(); expect(await asks(), "drawn late").toBe(true);
    await open(); await at(`<button>Sign in</button><script>setTimeout(() => { document.querySelector('button').onclick = () => { ${FORM} } }, 1200)</script>`);
    expect((await find()).clicked).toBe("Sign in"); expect(await asks(), "pressed too early").toBe(true);
    await open(); await at(`<button>Account</button><script>document.querySelector('button').onclick = () => { history.pushState({}, '', '/me'); document.body.innerHTML = '<a href="/login">Log in or create an account</a>'; }</script>`);
    expect((await find()).clicked).toBe("Account");
    // The app sees another page and asks again at once.
    await tab.waitForTimeout(100); expect((await find()).clicked).toBe("going"); await tab.waitForURL("**/login", { timeout: 5000 });
  }, 40_000);

  it("never presses what they are at, nor twice what opened something, nor round and round", async () => {
    const count = (label: string, then = "") => `<button>${label}</button><script>window.hits = 0; document.querySelector('button').onclick = () => { hits++; ${then} }</script>`;
    const hits = async (ms: number) => { await tab.waitForTimeout(ms); return tab.evaluate("hits"); };
    const [a, b, c, d] = [`document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;background:#fff">Choose your country</div>')`, "", "", ""];
    await open(); await at(count("Sign in", a)); await find(); expect(await hits(4000)).toBe(1);
    await open(); await at(count("Sign in", b)); await find(); expect(await hits(8000)).toBe(2);
    // What the press opened has a "Login" of its own: the form's, for them to press.
    await open(); await at(`<button id="in">Login</button><script>window.hits = 0; document.querySelector('#in').onclick = () => { history.pushState({}, '', '/in'); document.body.innerHTML = '<form onsubmit="hits++; return false"><input type="tel" placeholder="Mobile number"><button>Login</button></form>'; }</script>`); await find(); expect(await hits(4000)).toBe(0); expect((await look()).signIn).toBe(true);
    await open(); await at(count("Sign in", c)); await find(); await tab.mouse.click(200, 600); expect(await hits(4000)).toBe(1);
    await open(); await at(`<a href="/logout">Sign out</a>${count("Menu", d).replace("<button>", '<button aria-label="menu">')}`); await find(); expect(await hits(1500)).toBe(0);
  }, 40_000);

  it("a sign-in that goes on at another address of the site is still one there, until the site is the site again", async () => {
    await open(); html = `<p>.</p>`; await tab.goto(`https://auth.${SITE}/x`);
    await tab.evaluate(`location.href = "https://${SITE}/start?code=KEY"`); await tab.waitForURL("**/start?code=KEY");
    expect((await look()).signIn).toBe(true); expect((await look()).url).toBe(`https://${SITE}/start`);
    html = HOME; await tab.evaluate(`location.href = "https://${SITE}/home"`); await tab.waitForURL("**/home"); expect(await through()).toBe(true);
  });

  it("adding another account clears what the first one left on the page, once, and then finds the sign-in", async () => {
    await open(); await at(`<a href="#x">Sign in</a>`); await tab.evaluate("localStorage.setItem('token','first')");
    const shape = pageShape(SITE, { fresh: true });
    expect(await look(shape)).toBeNull(); await tab.waitForTimeout(500); expect(await tab.evaluate("localStorage.length")).toBe(0);
    await tab.evaluate("localStorage.setItem('token','second')"); expect((await look(shape)).loginLink).toBe(true); expect(await tab.evaluate("localStorage.getItem('token')")).toBe("second");
    expect((await find()).clicked).toBe("Sign in");
  });
});
