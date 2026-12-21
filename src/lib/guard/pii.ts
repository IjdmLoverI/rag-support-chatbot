/**
 * Masks personal data before it reaches logs. Stored conversations keep the original text
 * (support staff need it); only log lines and analytics exports go through here.
 */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;
const CARD_CANDIDATE = /\b(?:\d[ -]?){12,18}\d\b/g;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const PHONE = /(?<![\w])(?:\+?\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?)?\d{2,4}[ .-]\d{2,4}(?:[ .-]\d{2,4}){0,2}(?![\w])/g;
const IPV4 = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;

export function luhnValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (d < 0 || d > 9) return false;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length >= 13 && sum % 10 === 0;
}

export function redactPii(text: string): string {
  return text
    .replace(EMAIL, "[email]")
    .replace(IBAN, "[iban]")
    .replace(CARD_CANDIDATE, (match) => (luhnValid(match.replace(/[ -]/g, "")) ? "[card]" : match))
    .replace(SSN, "[ssn]")
    .replace(IPV4, "[ip]")
    .replace(PHONE, (match) =>
      match.replace(/\D/g, "").length >= 7 && !/^\d{4}-\d{2}-\d{2}$/.test(match) ? "[phone]" : match,
    );
}

/** Keeps enough of an address to recognise your own ("a***@example.com"). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

/** Deep-redacts every string inside a log context object. */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return redactPii(value);
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => redactValue(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = /password|secret|token|apikey|api_key|authorization|cookie/i.test(key)
      ? "[redacted]"
      : redactValue(v, depth + 1);
  }
  return out;
}
