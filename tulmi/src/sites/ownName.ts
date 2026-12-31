/**
 * THE NAME A COMPANY OWNS, of a host: "portal.college.edu" is college.edu's, "www.shop.co.in" is shop.co.in's.
 *
 *   ownName(host)   the shortest name its owner holds as a whole, or the host itself where it is one already, or where what it
 *                   stands under belongs to everybody ("acme.github.io" is nobody's but its own)
 *
 * A company's sign-in is often beside its site, not under it (sso.college.edu for portal.college.edu), so a sign-in may go anywhere under this
 * name. Never wider: an ending many strangers share is not a name anybody owns.
 */

/** Endings of two labels that are nobody's own: "co.in", "gov.uk", "com.au", and "bank.in", where every Indian bank now is. */
const SHARED = /^(?:(?:bank|fin)\.in|(?:co|com|net|org|gov|govt|ac|edu|edu|gob|gouv|nic|res|or|ne|go|sch|mil|firm|gen|ind|info|web|nom|ltd|plc|me|id|in|my)\.[a-z]{2})$/;
/** Places where anybody can have a name of their own. */
const HOSTING = new Set([
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "herokuapp.com", "web.app", "firebaseapp.com", "pages.dev", "workers.dev", "blogspot.com", "wordpress.com", "myshopify.com",
  "wixsite.com", "weebly.com", "webflow.io", "azurewebsites.net", "cloudfront.net", "amazonaws.com", "appspot.com", "run.app", "onrender.com", "fly.dev", "railway.app", "replit.app",
  "repl.co", "glitch.me", "surge.sh", "translate.goog", "ngrok.io", "ngrok-free.app", "bubbleapps.io", "framer.website", "notion.site", "carrd.co", "square.site", "godaddysites.com",
  // One to each company that uses them: their sign-in is under their own.
  "slack.com", "zendesk.com", "freshdesk.com", "atlassian.net", "okta.com", "auth0.com", "sharepoint.com", "salesforce.com", "instructure.com", "moodlecloud.com", "bamboohr.com", "greythr.com", "keka.com",
]);

export function ownName(host: string): string {
  const h = host.trim().toLowerCase().replace(/^\.+|\.$/g, "");
  const labels = h.split(".");
  if (labels.length <= 2) return h;
  const two = labels.slice(-2).join("."), three = labels.slice(-3).join(".");
  if (SHARED.test(two)) return three;
  return HOSTING.has(two) || HOSTING.has(three) ? h : two;
}
