import { describe, expect, it } from "vitest";
import { readQuick } from "../src/book/quick.js";

const keep = (person: string, way: string, minor?: number, what?: string) => ({
  t: "keep", person, way, ...(minor !== undefined ? { amount: { minor, currency: "INR" } } : {}), ...(what ? { what } : {}),
});
const ask = (a: string, person?: string) => ({ t: "ask", ask: a, ...(person ? { person } : {}) });

const yes: Array<[string, unknown]> = [
  // lent
  ["I lent Rahul 500", keep("Rahul", "lent", 50000)],
  ["i lent rahul 500", keep("rahul", "lent", 50000)],
  ["lent 500 to Rahul", keep("Rahul", "lent", 50000)],
  ["I lent 500 to Rahul", keep("Rahul", "lent", 50000)],
  ["I lent Rahul ₹500 for dinner", keep("Rahul", "lent", 50000, "dinner")],
  ["Rahul owes me 500", keep("Rahul", "lent", 50000)],
  ["Rahul owes me ₹500 for dinner", keep("Rahul", "lent", 50000, "dinner")],
  ["Rahul owes me Rs.500", keep("Rahul", "lent", 50000)],
  ["Rahul owes me 1.5k", keep("Rahul", "lent", 150000)],
  ["Rahul owes me 2 lakh", keep("Rahul", "lent", 20000000)],
  ["Priya di owes me 300 rupees", keep("Priya di", "lent", 30000)],
  ["mom owes me 100", keep("mom", "lent", 10000)],
  ["Rahul has to pay me 500", keep("Rahul", "lent", 50000)],
  ["Rahul ko 500 udhaar diye", keep("Rahul", "lent", 50000)],
  ["Rahul ko 500 udhaar diya", keep("Rahul", "lent", 50000)],
  ["Rahul bhai ko 500 udhaar de diye", keep("Rahul bhai", "lent", 50000)],
  ["Rahul se 500 lene hai", keep("Rahul", "lent", 50000)],
  ["Rahul se 500 lene hain", keep("Rahul", "lent", 50000)],
  ["Rahul se ₹500 lene hai.", keep("Rahul", "lent", 50000)],
  // borrowed
  ["I owe Rahul 500", keep("Rahul", "borrowed", 50000)],
  ["I owe Priya 300", keep("Priya", "borrowed", 30000)],
  ["I owe Rahul 500 for dinner", keep("Rahul", "borrowed", 50000, "dinner")],
  ["I borrowed 500 from Rahul", keep("Rahul", "borrowed", 50000)],
  ["Rahul lent me 500", keep("Rahul", "borrowed", 50000)],
  ["Rahul paid 300 for me", keep("Rahul", "borrowed", 30000)],
  ["I have to pay Rahul 500", keep("Rahul", "borrowed", 50000)],
  ["Rahul se 500 udhaar liye", keep("Rahul", "borrowed", 50000)],
  ["Rahul se 500 udhaar liya", keep("Rahul", "borrowed", 50000)],
  ["Rahul ko 500 dene hai", keep("Rahul", "borrowed", 50000)],
  ["Rahul ko 500 dene hain", keep("Rahul", "borrowed", 50000)],
  ["papa ko 2k dene hain", keep("papa", "borrowed", 200000)],
  // got back
  ["Rahul paid me back 200", keep("Rahul", "got_back", 20000)],
  ["Rahul paid me back", keep("Rahul", "got_back")],
  ["Rahul returned 200", keep("Rahul", "got_back", 20000)],
  ["Rahul gave me back 200", keep("Rahul", "got_back", 20000)],
  ["got 200 back from Rahul", keep("Rahul", "got_back", 20000)],
  ["Rahul ne 200 wapas diye", keep("Rahul", "got_back", 20000)],
  ["Rahul ne 200 wapas de diye", keep("Rahul", "got_back", 20000)],
  ["Rahul ne 200 wapas kar diye", keep("Rahul", "got_back", 20000)],
  ["Rahul paid me back $20", { t: "keep", person: "Rahul", way: "got_back", amount: { minor: 2000, currency: "USD" } }],
  // paid back
  ["I paid Rahul back 200", keep("Rahul", "paid_back", 20000)],
  ["I paid Rahul back", keep("Rahul", "paid_back")],
  ["I returned 200 to Rahul", keep("Rahul", "paid_back", 20000)],
  ["paid back Rahul 200", keep("Rahul", "paid_back", 20000)],
  ["Rahul ko 200 wapas diye", keep("Rahul", "paid_back", 20000)],
  ["Rahul ko 200 wapas de diye", keep("Rahul", "paid_back", 20000)],
  ["Rahul ko 200 wapas kar diye", keep("Rahul", "paid_back", 20000)],
  // asks
  ["how much does Rahul owe me", ask("with", "Rahul")],
  ["How much does Rahul owe me?", ask("with", "Rahul")],
  ["how much do I owe Rahul", ask("with", "Rahul")],
  ["does Rahul owe me anything", ask("with", "Rahul")],
  ["do I owe Rahul anything?", ask("with", "Rahul")],
  ["what's my balance with Rahul", ask("with", "Rahul")],
  ["Rahul ka hisaab", ask("with", "Rahul")],
  ["Rahul ka kitna baaki hai", ask("with", "Rahul")],
  ["who owes me", ask("owed_to_me")],
  ["who owes me money?", ask("owed_to_me")],
  ["who all owe me", ask("owed_to_me")],
  ["how much money do people owe me", ask("owed_to_me")],
  ["mujhe kitne paise lene hai", ask("owed_to_me")],
  ["mujhe kitne paise lene hain?", ask("owed_to_me")],
  ["who do I owe", ask("i_owe")],
  ["who do I owe money?", ask("i_owe")],
  ["how much do I owe", ask("i_owe")],
  ["how much do I owe in total?", ask("i_owe")],
  ["what do I owe", ask("i_owe")],
  ["mujhe kitne paise dene hai", ask("i_owe")],
  ["mujhe kitne paise dene hain", ask("i_owe")],
  ["show my money book", ask("all")],
  ["money I lent", ask("all")],
];

const no = [
  // A loan, a treat or a gift: only the person knows which, as with "gave Rahul 500".
  "I paid 800 for Rahul", "I paid 800 for Rahul's ticket",
  "gave Rahul 500", "I gave Rahul 500", "Rahul owes me 500 and remind me tomorrow", "he owes me 500", "she owes me 500", "someone owes me 500",
  "what is 500 rupees in dollars", "I lent my car to Rahul", "my salary is 50000", "Rahul owes me 500?", "I lent Rahul 500. He will pay Friday",
  "I lent Rahul 500 and Priya 300", "Rahul and Priya owe me 500", "I owe him 500", "I paid 800 for dinner", "Rahul owes me", "I lent Rahul",
  "Rahul paid me 500", "I paid Rahul 500", "lent Rahul 500 tomorrow", "also I owe Rahul 500", "hello", "", "how much is 500 rupees", "I lent Rahul 0",
  "Rahul owes me 500 for the dinner we had at the new place last Saturday night with everyone", "my password is 1234 and Rahul owes me 500",
  "I lent Rahul 4111 1111 1111 1111", "who owes the bank money", "how much does he owe me", "I owe them 500", "Rahul owes me 500; Priya owes me 300",
  "what is my balance", "Rahul will pay me 500 next week",
];

describe("readQuick", () => {
  it("has enough cases", () => {
    expect(yes.length).toBeGreaterThanOrEqual(40);
    expect(no.length).toBeGreaterThanOrEqual(20);
  });
  for (const [said, want] of yes) it(`reads: ${said}`, () => expect(readQuick(said)).toEqual(want));
  for (const said of no) it(`leaves to the bot: ${JSON.stringify(said)}`, () => expect(readQuick(said)).toBeNull());
});
