import { redactPii, redactValue } from "@/lib/guard/pii";

export type LogLevel = "debug" | "info" | "warn" | "error";

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(event: string, context?: Record<string, unknown>): void;
  info(event: string, context?: Record<string, unknown>): void;
  warn(event: string, context?: Record<string, unknown>): void;
  error(event: string, context?: Record<string, unknown>): void;
}

export type LogSink = (line: string, level: LogLevel) => void;

const consoleSink: LogSink = (line, level) => {
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
};

/** JSON-lines logger; every string in every context is passed through the PII redactor. */
export function createLogger(minLevel: LogLevel = "info", sink: LogSink = consoleSink): Logger {
  const write = (level: LogLevel, event: string, context?: Record<string, unknown>) => {
    if (ORDER[level] < ORDER[minLevel]) return;
    const entry = {
      ts: new Date().toISOString(),
      level,
      event: redactPii(event),
      ...(context ? (redactValue(context) as Record<string, unknown>) : {}),
    };
    sink(JSON.stringify(entry), level);
  };
  return {
    debug: (e, c) => write("debug", e, c),
    info: (e, c) => write("info", e, c),
    warn: (e, c) => write("warn", e, c),
    error: (e, c) => write("error", e, c),
  };
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
