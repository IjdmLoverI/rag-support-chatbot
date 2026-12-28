import { describe, expect, it, vi } from "vitest";
import { checkCredentials, checkSession, createSessionToken, readCookie, sessionCookie, sessionVersion, verifySessionToken } from "@/lib/auth/session";
import { loadConfig } from "@/lib/config";
import type { TicketRecord } from "@/lib/db/types";
import { decideCors } from "@/lib/http/cors";
import { clientIp, UNTRUSTED_CLIENT } from "@/lib/http/request";
import { EmailNotifier, escapeSlack, formatTicketMessage, NotifyError, SlackNotifier, TelegramNotifier } from "@/lib/handoff/notifiers";
import { createNotifiers } from "@/lib/handoff/service";

const ticket: TicketRecord = {
  id: "t1",
  ref: "KB-1001",
  conversationId: "c1",
  botId: "kitebird",
  email: "sam@example.com",
  name: "Sam",
  question: "Can I pay with crypto?",
  status: "open",
  transcript: [
    { role: "user", content: "Can I pay with crypto?", createdAt: "2026-11-01T10:00:00.000Z" },
    { role: "assistant", content: "I couldn't find that in the help centre.", createdAt: "2026-11-01T10:00:02.000Z" },
  ],
  createdAt: "2026-11-01T10:01:00.000Z",
  updatedAt: "2026-11-01T10:01:00.000Z",
};

const okFetch = () => vi.fn(async () => new Response("ok", { status: 200 })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe("notifiers (network mocked)", () => {
  const message = formatTicketMessage(ticket, "http://localhost:3201");

  it("formats a readable ticket message with a link to the inbox", () => {
    expect(message.subject).toBe("[KB-1001] Can I pay with crypto?");
    expect(message.text).toContain("Sam <sam@example.com>");
    expect(message.text).toContain("Customer: Can I pay with crypto?");
    expect(message.text).toContain("http://localhost:3201/admin/inbox?ticket=t1");
  });

  it("posts to a Slack incoming webhook", async () => {
    const f = okFetch();
    await new SlackNotifier("https://hooks.slack.test/T/B/X", f).send(ticket, message);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://hooks.slack.test/T/B/X");
    expect(JSON.parse(String(init.body)).text).toContain("KB-1001");
  });

  it("escapes visitor text for Slack so it cannot ping the channel or disguise a link", async () => {
    const hostile: TicketRecord = {
      ...ticket,
      name: "<!here>",
      question: "<!channel> urgent <https://kitebird-admin.evil.example/login|Open KB-1042 in the inbox> & more",
      transcript: [{ role: "user", content: "<@U024BE7LH> <!subteam^S1|@support>", createdAt: ticket.createdAt }],
    };
    const f = okFetch();
    await new SlackNotifier("https://hooks.slack.test/x", f).send(hostile, formatTicketMessage(hostile, "http://localhost:3201"));
    const body = JSON.parse(String((f.mock.calls[0] as [string, RequestInit])[1].body)) as { text: string; unfurl_links: boolean };
    expect(body.text).not.toMatch(/<[!@]|<https?:/);
    expect(body.text).toContain("&lt;!channel&gt;");
    expect(body.text).toContain("&lt;https://kitebird-admin.evil.example/login|Open KB-1042 in the inbox&gt;");
    expect(body.text).toContain("&amp; more");
    expect(body.unfurl_links).toBe(false);
    expect(escapeSlack("a < b > c & d")).toBe("a &lt; b &gt; c &amp; d");
  });

  it("writes the transcript as plain text with one line per list item", () => {
    const answered: TicketRecord = {
      ...ticket,
      transcript: [
        { role: "user", content: "My display shows E07", createdAt: ticket.createdAt },
        {
          role: "assistant",
          content: "Here is what the help centre says:\n\n- You see **E07**, which always needs our team [1]\n- If you still see E08, restart the bike [2]",
          createdAt: ticket.createdAt,
        },
      ],
    };
    const { text } = formatTicketMessage(answered, "http://localhost:3201");
    expect(text).not.toContain("**");
    expect(text).toContain("Bot: Here is what the help centre says:\n  - You see E07, which always needs our team [1]\n  - If you still see E08");
  });

  it("calls Telegram sendMessage as plain text", async () => {
    const f = okFetch();
    await new TelegramNotifier("123:abc", "-100200", f, "https://tg.test").send(ticket, message);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://tg.test/bot123:abc/sendMessage");
    const body = JSON.parse(String(init.body));
    expect(body.chat_id).toBe("-100200");
    expect(body).not.toHaveProperty("parse_mode");
  });

  it("keeps a long handoff under Telegram's limit, with the inbox link", async () => {
    const f = okFetch();
    const long = { ...ticket, question: "word ".repeat(400), transcript: Array.from({ length: 6 }, () => ({ ...ticket.transcript[0]!, content: "text ".repeat(120) })) };
    const message = formatTicketMessage(long, "http://localhost:3201");
    expect(message.text.length).toBeGreaterThan(4096);
    await new TelegramNotifier("123:abc", "-100200", f, "https://tg.test").send(long, message);
    const { text } = JSON.parse(String((f.mock.calls[0] as [string, RequestInit])[1].body)) as { text: string };
    expect(text.length).toBeLessThanOrEqual(4096);
    expect(text).toMatch(/Open in the inbox: http:\/\/localhost:3201\/admin\/inbox\?ticket=t1$/);
  });

  it("writes the subject on one line", () => {
    expect(formatTicketMessage({ ...ticket, question: "One\r\ntwo\n three" }, "http://localhost:3201").subject).toBe("[KB-1001] One two three");
  });

  it("gives every channel a time limit", async () => {
    const f = okFetch();
    await new SlackNotifier("https://hooks.slack.test/x", f).send(ticket, message);
    await new TelegramNotifier("t", "1", f).send(ticket, message);
    await new EmailNotifier({ apiKey: "k", from: "a", to: "b" }, f).send(ticket, message);
    expect(f.mock.calls.map((c) => (c as [string, RequestInit])[1].signal)).toEqual(Array(3).fill(expect.any(AbortSignal)));
  });

  it("sends email with reply-to set to the visitor", async () => {
    const f = okFetch();
    await new EmailNotifier({ apiKey: "re_test", from: "bot@kitebird.example", to: "a@kitebird.example, b@kitebird.example" }, f, "https://mail.test/emails").send(ticket, message);
    const [, init] = f.mock.calls[0] as [string, RequestInit];
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer re_test");
    const body = JSON.parse(String(init.body));
    expect(body.to).toEqual(["a@kitebird.example", "b@kitebird.example"]);
    expect(body.reply_to).toBe("sam@example.com");
  });

  it("raises NotifyError on a non-2xx answer", async () => {
    const f = vi.fn(async () => new Response("bad", { status: 500 })) as unknown as typeof fetch;
    await expect(new SlackNotifier("https://hooks.slack.test/x", f).send(ticket, message)).rejects.toBeInstanceOf(NotifyError);
  });

  it("uses live adapters only for channels with keys", () => {
    const notifiers = createNotifiers(loadConfig({ SLACK_WEBHOOK_URL: "https://hooks.slack.test/x", TELEGRAM_BOT_TOKEN: "t" }));
    expect(notifiers.map((n) => [n.channel, n.live])).toEqual([
      ["slack", true],
      ["telegram", false],
      ["email", false],
    ]);
  });
});

describe("admin session tokens", () => {
  const secret = "s3cret";

  it("round-trips and expires", () => {
    const token = createSessionToken("admin@kitebird.example", secret, 0, "v1");
    expect(verifySessionToken(token, secret, 1000)?.sub).toBe("admin@kitebird.example");
    expect(verifySessionToken(token, secret, 13 * 3600 * 1000)).toBeNull();
  });

  it("rejects tampering and other secrets", () => {
    const token = createSessionToken("admin@kitebird.example", secret, 0, "v1");
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "evil", exp: 9e9, v: "v1" })).toString("base64url");
    expect(verifySessionToken(`${forged}.${sig}`, secret, 0)).toBeNull();
    expect(verifySessionToken(`${body}.${sig}`, "other", 0)).toBeNull();
    expect(verifySessionToken("garbage", secret, 0)).toBeNull();
  });

  it("accepts a session only for the configured admin and the current version", () => {
    const creds = { email: "admin@kitebird.example", password: "pw-1" };
    const v0 = sessionVersion(secret, creds, 0);
    const token = createSessionToken(creds.email, secret, 0, v0);
    const expected = { secret, nowMs: 1000, email: "Admin@Kitebird.example", version: v0 };
    expect(checkSession(token, expected)?.sub).toBe(creds.email);
    expect(checkSession(token, { ...expected, version: sessionVersion(secret, creds, 1) })).toBeNull();
    expect(checkSession(token, { ...expected, version: sessionVersion(secret, { ...creds, password: "pw-2" }, 0) })).toBeNull();
    expect(checkSession(token, { ...expected, email: "other@kitebird.example" })).toBeNull();
    expect(v0).not.toContain("pw-1");
  });

  it("checks credentials case-insensitively for the email only", () => {
    const expected = { email: "Admin@Kitebird.example", password: "pw" };
    expect(checkCredentials("admin@kitebird.example", "pw", expected)).toBe(true);
    expect(checkCredentials("admin@kitebird.example", "PW", expected)).toBe(false);
    expect(checkCredentials("admin@kitebird.example", "pw", {})).toBe(false);
  });

  it("builds an HttpOnly SameSite cookie and reads it back", () => {
    const cookie = sessionCookie("abc.def", true);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
    expect(readCookie("a=1; ragbot_admin=abc.def; b=2", "ragbot_admin")).toBe("abc.def");
  });
});

describe("CORS and client IP", () => {
  const app = "http://localhost:3201";

  it("allows listed origins with exact headers and blocks the rest", () => {
    const ok = decideCors("http://localhost:3211", app, ["http://localhost:3211"]);
    expect(ok.allowed).toBe(true);
    expect(ok.headers["Access-Control-Allow-Origin"]).toBe("http://localhost:3211");
    expect(ok.headers.Vary).toBe("Origin");
    const blocked = decideCors("https://evil.example", app, ["http://localhost:3211"]);
    expect(blocked.allowed).toBe(false);
    expect(blocked.headers).not.toHaveProperty("Access-Control-Allow-Origin");
  });

  it("treats same-origin and origin-less requests as allowed without CORS headers", () => {
    expect(decideCors(app, app, []).allowed).toBe(true);
    expect(decideCors(null, app, [])).toEqual({ allowed: true, headers: {}, origin: null });
  });

  const withXff = (xff: string, extra: Record<string, string> = {}) =>
    new Request("http://x", { headers: { "x-forwarded-for": xff, ...extra } });

  it("never believes X-Forwarded-For without a trusted proxy", () => {
    // `next start` keeps a client's own header, so any entry in it may be forged.
    expect(clientIp(withXff("203.0.113.7"), { trustProxyHops: 0 })).toBe(UNTRUSTED_CLIENT);
    expect(clientIp(withXff("6.6.6.6, 10.0.0.2"), { trustProxyHops: 0 })).toBe(UNTRUSTED_CLIENT);
    expect(clientIp(new Request("http://x"), { trustProxyHops: 0 })).toBe(UNTRUSTED_CLIENT);
  });

  it("takes the entry the outermost trusted proxy appended, not the client's own entries", () => {
    // Client forged "1.1.1.1"; nginx appended the real address 198.51.100.4.
    expect(clientIp(withXff("1.1.1.1, 198.51.100.4"), { trustProxyHops: 1 })).toBe("198.51.100.4");
    // Two proxies: the CDN appended the client, the load balancer appended the CDN.
    expect(clientIp(withXff("1.1.1.1, 198.51.100.4, 10.0.0.2"), { trustProxyHops: 2 })).toBe("198.51.100.4");
    // Fewer entries than proxies: the request did not come through all of them.
    expect(clientIp(withXff("198.51.100.4"), { trustProxyHops: 2 })).toBe(UNTRUSTED_CLIENT);
  });

  it("counts the addresses of one IPv6 connection as one visitor", () => {
    const ip = (address: string) => clientIp(withXff(address), { trustProxyHops: 1 });
    expect(ip("2001:db8:1:2::1")).toBe(ip("2001:db8:1:2:aaaa:bbbb:cccc:dddd"));
    expect(ip("2001:db8:1:2::1")).not.toBe(ip("2001:db8:1:3::1"));
    expect(ip("::ffff:198.51.100.4")).toBe("198.51.100.4");
  });

  it("prefers a platform header the edge overwrites", () => {
    const req = withXff("1.1.1.1", { "cf-connecting-ip": "198.51.100.9" });
    expect(clientIp(req, { trustProxyHops: 1, clientIpHeader: "cf-connecting-ip" })).toBe("198.51.100.9");
    expect(clientIp(withXff("1.1.1.1"), { trustProxyHops: 0, clientIpHeader: "cf-connecting-ip" })).toBe(UNTRUSTED_CLIENT);
  });
});
