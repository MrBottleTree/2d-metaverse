export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  event: string;
  [key: string]: unknown;
}

export interface Logger {
  info(event: string, meta?: Record<string, unknown>): void;
  warn(event: string, meta?: Record<string, unknown>): void;
  error(event: string, meta?: Record<string, unknown>): void;
}

export type LogWriter = (level: LogLevel, line: string) => void;

const defaultWriter: LogWriter = (level, line) => {
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
};

/**
 * Creates a lightweight JSON-line structured logger with zero external dependencies.
 * Callers must never pass raw secrets (passwords, raw tokens, JWTs) in `meta`.
 */
export function createLogger(writer: LogWriter = defaultWriter): Logger {
  const emit = (
    level: LogLevel,
    event: string,
    meta?: Record<string, unknown>,
  ) => {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      ...meta,
    };
    writer(level, JSON.stringify(entry));
  };

  return {
    info: (event, meta) => emit("info", event, meta),
    warn: (event, meta) => emit("warn", event, meta),
    error: (event, meta) => emit("error", event, meta),
  };
}
