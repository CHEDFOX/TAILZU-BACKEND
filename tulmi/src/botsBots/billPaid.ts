/**
 * A BILL PAID FROM TALK IS PAID IN THE PLAN TOO. Their "I've paid" (POST /v1/shell/receipts) is about a payment; the bill on their list with the same name and
 * payee is that payment. Ticked here as its own "Already paid" does it, so next month's is made, and nobody goes on asking for this one.
 */
import { calendar } from "../calendar/index.js";
import { dayKey } from "./activityWhen.js";
import { owedKey, PAID_MS } from "./activityWork.js";
import { planCapture } from "./planCapture.js";

/** The day in the east of the world: where the person is isn't known here, and a day too many does no harm. */
const EAST = 14 * 60;

/** The bill it was for, ticked: its id, or null when there is none. One payment is one bill: the oldest, and none that is due later than a payment is made ahead. */
export async function billPaid(userId: string, paid: { title: string; payee: string }, now: number): Promise<string | null> {
  const key = owedKey(paid.title, paid.payee);
  if (!key) return null;
  const bill = (await calendar().openTasks(userId)).find((t) => t.kind === "due" && !!t.due && !t.fixed && owedKey(t.title, t.payee) === key && t.due <= dayKey(now + PAID_MS, EAST));
  if (!bill) return null;
  const capture = planCapture();
  if (capture) await capture.paid(userId, bill.id, true); else await calendar().tickTask(userId, bill.id, true);
  return bill.id;
}
