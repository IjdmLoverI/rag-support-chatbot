import { describe, expect, it } from "vitest";
import { isFollowUp, retrievalQuery } from "@/lib/chat/service";

const history = [
  { role: "user" as const, content: "What tyre pressure should I use on the Trail?" },
  { role: "assistant" as const, content: "Run the Trail at 22 to 28 psi [1]." },
];

describe("follow-up detection", () => {
  it.each(["And on the Fold?", "What about the Glide?", "how about in winter?", "How long does it take?", "Can I return it?", "Why?"])(
    "borrows context for %s",
    (message) => {
      expect(isFollowUp(message)).toBe(true);
      expect(retrievalQuery(message, history)).toBe(`${history[0]?.content} ${message}`);
    },
  );

  it.each([
    "How do I return my bike?",
    "Can I change my delivery address?",
    "What does error E07 mean?",
    "Is there a warranty?",
    "Is it possible to pay with PayPal?",
  ])("searches %s on its own", (message) => {
    expect(isFollowUp(message)).toBe(false);
    expect(retrievalQuery(message, history)).toBe(message);
  });

  it("has nothing to borrow at the start of a conversation", () => {
    expect(retrievalQuery("And on the Fold?", [])).toBe("And on the Fold?");
  });
});
