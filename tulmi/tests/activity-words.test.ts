/**
 * AN AMOUNT OF MONEY, AND WHAT ONLY LOOKS LIKE ONE (src/botsBots/activityWords.ts): the names on Activities are what people asked, in English, Hinglish and Hindi, without the
 * sum in them and with everything else still there; and no words of X0's that name a sum are shown.
 */
import { expect, it } from "vitest";
import { MONEY, sumIn, withoutSum } from "../src/botsBots/activityWords.js";

it("a sum goes out of a name with the words that go with it, in the three ways it is said", () => {
  const cases: Record<string, string> = {
    "a good phone under 20k": "a good phone", "find a flight under ₹6,000 to goa": "find a flight to goa", "phone 20000 ke andar": "phone", "20k se kam ka phone": "phone",
    "20 hazaar ke andar phone": "phone", "5 lakh tak ki car": "car", "₹500 wala recharge": "recharge", "Ravi ko 500 rupaye bhejo": "Ravi ko bhejo", "between 500 and 1000 rupees shoes": "shoes",
    "from ₹500 to ₹1,000 shoes": "shoes", "500-1000 rupees shoes": "shoes", "shoes for Rs.1,299": "shoes", "a gift for 50 dollars": "a gift", "book under ₹300 and pen under ₹20": "book and pen",
    "२०० रुपये का खाना": "खाना", "20 हज़ार के अंदर फोन": "फोन", "send 500 to Ravi": "send to Ravi", "budget 20000 phone": "phone", "₹500": "", "budget of 20k": "",
  };
  for (const [said, name] of Object.entries(cases)) expect(withoutSum(said), said).toBe(name);
});

it("how far, how long, how many and which year stay where they were", () => {
  for (const x of [
    "restaurants within 5 km", "less than 2 hours flights to goa", "laptop under 1.5 kg", "a hall for up to 100 people", "movies below 90 minutes", "a 5k run in goa", "10k run plan", "trails under 1500 m",
    "table for 4", "iPhone 15 cases", "top 10 phones of 2026", "2026 tak ka plan", "between 2 and 4 pm", "inr to usd rate", "gift ideas for 30 year old",
  ]) expect(withoutSum(x), x).toBe(x);
});

it("X0's own words name a sum also where nothing but the word beside it says so", () => {
  for (const x of ["Paid 1240 to BESCOM.", "Sent 500 to Ravi on GPay", "Your balance is 45,230", "Total 1,240.50", "Phones under 20k are open", "500 rupaye bhej diye", "५०० रुपये भेज दिए", "It costs 1.5 lac", "50 bucks"]) expect(sumIn(x), x).toBe(true);
  for (const x of ["Sent 3 files to Ravi", "Added 2 items to cart", "Set for 5 pm", "Sorted 212 files into Pictures", "Turned the volume down to 20"]) expect(sumIn(x), x).toBe(false);
  for (const x of ["500 rupaye", "20 हज़ार", "500 रूपये", "1.5 lac"]) expect(MONEY.test(x), x).toBe(true);
});

it("does not take long over something very long", () => {
  const t = performance.now();
  withoutSum("for of in under ".repeat(3000)); withoutSum("1,2.".repeat(9000));
  expect(performance.now() - t).toBeLessThan(500);
});
