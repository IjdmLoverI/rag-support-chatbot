/** Builds a streaming Response with server-sent events, for faking provider APIs. */
export function sseResponse(events: { event?: string; data: unknown }[], init: ResponseInit = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const e of events) {
        const data = typeof e.data === "string" ? e.data : JSON.stringify(e.data);
        controller.enqueue(encoder.encode(`${e.event ? `event: ${e.event}\n` : ""}data: ${data}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" }, ...init });
}

/** A Messages API stream that writes `texts` as text deltas and ends with `stopReason`. */
export function anthropicStream(texts: string[], stopReason = "end_turn", extraBlocks: unknown[] = [], usage: Record<string, unknown> = {}) {
  const events: { event: string; data: unknown }[] = [
    {
      event: "message_start",
      data: {
        type: "message_start",
        message: {
          id: "msg_test",
          type: "message",
          role: "assistant",
          model: "claude-opus-5-5",
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 120, output_tokens: 1 },
        },
      },
    },
    { event: "content_block_start", data: { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } } },
    ...texts.map((text) => ({
      event: "content_block_delta",
      data: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
    })),
    { event: "content_block_stop", data: { type: "content_block_stop", index: 0 } },
    ...extraBlocks.map((data) => ({ event: (data as { type: string }).type, data })),
    {
      event: "message_delta",
      data: { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 20, ...usage } },
    },
    { event: "message_stop", data: { type: "message_stop" } },
  ];
  return sseResponse(events);
}

export function openaiStream(texts: string[], finishReason: string | null = "stop") {
  return sseResponse([
    ...texts.map((content, i) => ({
      data: {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-5-mini",
        choices: [{ index: 0, delta: i === 0 ? { role: "assistant", content } : { content }, finish_reason: null }],
      },
    })),
    {
      data: {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-5-mini",
        choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
      },
    },
    {
      data: {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1,
        model: "gpt-5-mini-2025-08-07",
        choices: [],
        usage: { prompt_tokens: 900, completion_tokens: 40, total_tokens: 940, prompt_tokens_details: { cached_tokens: 512 } },
      },
    },
    { data: "[DONE]" },
  ]);
}

export async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of iterable) out.push(item);
  return out;
}
