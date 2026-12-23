import { HttpStatus } from "@2d-metaverse/shared";
import type { MiddlewareHandler } from "hono";
import type { Logger } from "../lib/logger.ts";

/**
 * Logs every HTTP request upon completion with method, path, status, and duration.
 */
export function createRequestLoggerMiddleware(
  logger: Logger,
): MiddlewareHandler {
  return async (context, next) => {
    const startNs = process.hrtime.bigint();
    await next();

    // Use monotonic high-resolution clock (nanoseconds); serialize as string since JSON.stringify rejects bigint.
    const durationNs = (process.hrtime.bigint() - startNs).toString();
    const status = context.res.status;
    const meta = {
      method: context.req.method,
      path: context.req.path,
      status,
      durationNs,
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      logger.error("http.request", meta);
    } else if (status >= HttpStatus.BAD_REQUEST) {
      logger.warn("http.request", meta);
    } else {
      logger.info("http.request", meta);
    }
  };
}
