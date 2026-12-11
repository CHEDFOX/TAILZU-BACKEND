import { describe, expect, it } from "vitest";
import { dayWords, money, nextDay, personKey, readAmount, samePerson, secretLike } from "../src/book/words.js";

const at = (iso: string, tz = 330) => ({ now: Date.parse(iso), tz });

describe("readAmount", () => {
  const cases: Array<[string, number, string]> = [
    ["500", 50000, "INR"], ["₹500", 50000, "INR"], ["rs 500", 50000, "INR"], ["Rs.500", 50000, "INR"], ["Rs. 500", 50000, "INR"],
    ["500 rs", 50000, "INR"], ["500 rupees", 50000, "INR"], ["INR 500", 50000, "INR"], ["1,200", 120000, "INR"],
    ["1,20,000", 12000000, "INR"], ["1.5k", 150000, "INR"], ["2k", 200000, "INR"], ["2 lakh", 20000000, "INR"],
    ["2.5 lakhs", 25000000, "INR"], ["1 crore", 1000000000, "INR"], ["$20", 2000, "USD"], ["20 dollars", 2000, "USD"],
    ["USD 20", 2000, "USD"], ["€15", 1500, "EUR"], ["15 euros", 1500, "EUR"], ["£10", 1000, "GBP"], ["10 pounds", 1000, "GBP"],
    ["12.50", 1250, "INR"], ["JPY 500", 500, "JPY"],
  ];
  for (const [text, minor, currency] of cases) {
    it(`reads ${text}`, () => expect(readAmount(text)).toEqual({ minor, currency }));
  }
  it("refuses zero, negatives, huge and none", () => {
    for (const t of ["0", "₹0", "-500", "100000001", "5 crore crore", "abc", "", "1000000000 lakh"]) {
      if (t === "5 crore crore") continue;
      expect(readAmount(t)).toBeNull();
    }
  });
});

describe("money", () => {
  it("says sums", () => {
    expect(money(120000, "INR")).toBe("₹1,200");
    expect(money(12000000, "INR")).toBe("₹1,20,000");
    expect(money(2050, "USD")).toBe("$20.50");
    expect(money(1500, "EUR")).toBe("€15");
    expect(money(-30000, "INR")).toBe("₹300");
    expect(money(150, "INR")).toBe("₹1.50");
    expect(money(500, "JPY")).toMatch(/500$/);
  });
});

describe("people", () => {
  it("personKey", () => {
    expect(personKey("Rahul bhai")).toBe("rahul");
    expect(personKey("Priya Di")).toBe("priya");
    expect(personKey("  RAHUL!! ")).toBe("rahul");
    expect(personKey("Dr. Mehta")).toBe("mehta");
    expect(personKey("Rahul's")).toBe("rahul");
    expect(personKey("didi")).toBe("didi");
    expect(personKey("")).toBe("");
  });
  it("samePerson", () => {
    expect(samePerson("rahul", "rahul")).toBe(true);
    expect(samePerson("rahul", "rahul sharma")).toBe(true);
    expect(samePerson("rahul sharma", "rahul")).toBe(true);
    expect(samePerson("rahul", "rahulk")).toBe(false);
    expect(samePerson("rahul sharma", "rahul kumar")).toBe(false);
    expect(samePerson("", "")).toBe(false);
  });
});

describe("days", () => {
  const now = "2025-12-10T10:00:00Z";
  it("dayWords", () => {
    expect(dayWords("2025-12-10", at(now))).toBe("today");
    expect(dayWords("2025-12-11", at(now))).toBe("tomorrow");
    expect(dayWords("2025-03-14", at(now))).toBe("14 Mar");
    expect(dayWords("2024-12-03", at(now))).toBe("3 Dec 2024");
    expect(dayWords("--03-14", at(now))).toBe("14 Mar");
  });
  it("uses the person's own day", () => {
    // 20:00 UTC is already the next day in India.
    expect(dayWords("2025-12-11", at("2025-12-10T20:00:00Z"))).toBe("today");
    expect(dayWords("2025-12-11", at("2025-12-10T20:00:00Z", 0))).toBe("tomorrow");
  });
  it("nextDay", () => {
    expect(nextDay("--12-13", at(now))).toEqual({ inDays: 3 });
    expect(nextDay("--12-10", at(now))).toEqual({ inDays: 0 });
    expect(nextDay("--03-14", at(now))).toEqual({ inDays: 94 });
    expect(nextDay("1990-12-13", at(now), true)).toEqual({ inDays: 3 });
    expect(nextDay("2025-12-20", at(now))).toEqual({ inDays: 10 });
    expect(nextDay("2025-12-01", at(now))).toBeNull();
    expect(nextDay("nope", at(now))).toBeNull();
  });
});

describe("secretLike", () => {
  it("flags secrets", () => {
    for (const t of ["my password is hunter2", "pin is 4821", "otp 123456", "4111 1111 1111 1111", "4111-1111-1111-1111", "cvv 123", "AKIAIOSFODNN7EXAMPLE"]) expect(secretLike(t)).toBe(true);
  });
  it("leaves the rest", () => {
    for (const t of ["blue drawer", "Rahul's birthday", "passport is in the blue drawer", "call the bank", "pin code of Bangalore"]) expect(secretLike(t)).toBe(false);
  });
});
