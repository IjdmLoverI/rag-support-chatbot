export function sseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface ParsedSseEvent {
  event: string;
  data: string;
}

/** Incremental SSE parser shared by the widget and the tests. Feed it chunks; it returns whole events. */
export class SseParser {
  private buffer = "";

  push(chunk: string): ParsedSseEvent[] {
    this.buffer += chunk.replace(/\r\n?/g, "\n");
    const events: ParsedSseEvent[] = [];
    let index = this.buffer.indexOf("\n\n");
    while (index !== -1) {
      const raw = this.buffer.slice(0, index);
      this.buffer = this.buffer.slice(index + 2);
      let event = "message";
      const data: string[] = [];
      for (const line of raw.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
      }
      if (data.length) events.push({ event, data: data.join("\n") });
      index = this.buffer.indexOf("\n\n");
    }
    return events;
  }
}
