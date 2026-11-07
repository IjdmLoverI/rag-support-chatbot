const STOPWORDS = new Set(
  (
    "a an and are as at be been but by can could did do does doing for from had has have " +
    "how i if in into is it its just me my of on or our so than that the their them then " +
    "there these they this to was we were what when where which while who why will with " +
    "would you your yours about after again all also am any because before being both " +
    "each few further here him his her hers more most no nor not only other out over own " +
    "same she should some such too under until up very off once us get got im ive dont " +
    "please thanks hi hello hey"
  ).split(" "),
);

/**
 * A deliberately small English stemmer: it only folds the suffixes that matter for
 * help-centre text (plurals, -ing, -ed, trailing e), so "charging", "charged" and
 * "charge" meet at "charg".
 */
export function stem(token: string): string {
  if (/^\d/.test(token)) return token;
  let t = token;
  if (t.length > 4 && t.endsWith("ies")) t = `${t.slice(0, -3)}y`;
  else if (t.endsWith("sses")) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith("s") && !/(ss|us|is)$/.test(t)) t = t.slice(0, -1);

  if (t.length > 5 && t.endsWith("ing")) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith("ed")) t = t.slice(0, -2);

  if (t.length > 4 && t.endsWith("e")) t = t.slice(0, -1);
  return t;
}

export function normalizeText(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Splits text into stemmed search terms, dropping stopwords and one-letter noise. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeText(text).split(/[^a-z0-9]+/)) {
    if (!raw) continue;
    const isNumber = /^\d+$/.test(raw);
    if (!isNumber && (raw.length < 2 || STOPWORDS.has(raw))) continue;
    out.push(stem(raw));
  }
  return out;
}

export function uniqueTerms(text: string): string[] {
  return [...new Set(tokenize(text))];
}

/** Rough token count used for chunk sizing (whitespace words, not model tokens). */
export function countWords(text: string): number {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}
