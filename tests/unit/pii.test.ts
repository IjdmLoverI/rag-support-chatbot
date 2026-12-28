import { describe, expect, it } from "vitest";
import { luhnValid, redactPii, redactValue } from "@/lib/guard/pii";
import { createLogger } from "@/lib/guard/logger";

describe("redactPii", () => {
  it("masks email addresses", () => {
    expect(redactPii("Write to jane.doe+bikes@example.com today")).toBe("Write to [email] today");
  });

  it("masks phone numbers in common formats", () => {
    expect(redactPii("Call +1 555 0142 or (415) 555-0199 or 044-123-45-67")).toBe("Call [phone] or [phone] or [phone]");
  });

  it("masks phone numbers written without separators", () => {
    for (const phone of ["+380671234567", "0671234567", "4155550134", "(067)1234567", "+380 671234567", "+371 26123456", "+49 1512 3456789"]) {
      expect(redactPii(`Call ${phone} please`), phone).toMatch(/^Call (\+380 )?\[phone\] please$/);
    }
  });

  it("keeps ids in the log readable", () => {
    for (const id of ["550e8400-e29b-41d4-a716-446655440000", "65596d10-1234-4567-8901-8f7d67b674d0", "FD26A00123"]) expect(redactPii(id)).toBe(id);
  });

  it("masks card numbers only when they pass the Luhn check", () => {
    expect(redactPii("card 4111 1111 1111 1111 ok")).toBe("card [card] ok");
    expect(redactPii("order 1234 5678 9012 3456")).not.toContain("[card]");
  });

  it("masks IBANs, SSNs and IPv4 addresses", () => {
    expect(redactPii("IBAN DE89 3704 0044 0532 0130 00")).toBe("IBAN [iban]");
    expect(redactPii("iban nl91abna0417164300")).toBe("iban [iban]");
    expect(redactPii("SSN 123-45-6789")).toBe("SSN [ssn]");
    expect(redactPii("from 203.0.113.42")).toBe("from [ip]");
  });

  it("keeps ordinary numbers, prices, dates and error codes", () => {
    const text = "The Glide costs $1,899, charges in 4.5 hours, code E04, ordered 2026-10-21, 30 days. The v26 with long name costs more than kb12 does.";
    expect(redactPii(text)).toBe(text);
  });
});

describe("luhnValid", () => {
  it("accepts a known test number and rejects a changed digit", () => {
    expect(luhnValid("4242424242424242")).toBe(true);
    expect(luhnValid("4242424242424241")).toBe(false);
  });
});

describe("redactValue and the logger", () => {
  it("redacts nested strings and hides secret-looking keys", () => {
    expect(redactValue({ user: { email: "a@b.co" }, apiKey: "sk-123", list: ["call 555-0142-99"] })).toEqual({
      user: { email: "[email]" },
      apiKey: "[redacted]",
      list: ["call [phone]"],
    });
  });

  it("keeps token counts, which only look like secrets by name", () => {
    expect(redactValue({ llm: { inputTokens: 750, token: "abc" } })).toEqual({ llm: { inputTokens: 750, token: "[redacted]" } });
  });

  it("never writes raw PII to the log sink", () => {
    const lines: string[] = [];
    const logger = createLogger("debug", (line) => lines.push(line));
    logger.info("chat.answer", { question: "My email is sam@example.com and card 4111111111111111" });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain("sam@example.com");
    expect(lines[0]).not.toContain("4111111111111111");
    expect(JSON.parse(lines[0] as string).question).toBe("My email is [email] and card [card]");
  });

  it("drops entries below the minimum level", () => {
    const lines: string[] = [];
    const logger = createLogger("warn", (line) => lines.push(line));
    logger.info("ignored");
    logger.warn("kept");
    expect(lines.map((l) => JSON.parse(l).event)).toEqual(["kept"]);
  });
});
