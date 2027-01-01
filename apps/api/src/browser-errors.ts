import { browserErrorKinds, browserErrorPath } from "@chalmers-choir/logging/browser-contract";
import { browserErrorReporter } from "@chalmers-choir/logging/hono";
import { createRoute, z } from "@hono/zod-openapi";
import type { Api, AppEnv } from "./auth/routes";
import { log } from "./log";

const kind = z.enum(browserErrorKinds);
const body = z.union([
  z.strictObject({ kind }),
  z.strictObject({
    kind,
    asset: z.number().int().min(0).max(0xffffffff),
    line: z.number().int().min(1).max(1_000_000),
    column: z.number().int().min(1).max(100_000_000),
  }),
]);

const browserErrorRoute = createRoute({
  operationId: "reportBrowserError",
  method: "post",
  path: browserErrorPath,
  request: { body: { required: true, content: { "application/json": { schema: body } } } },
  responses: {
    204: { description: "Accepted sanitized browser exception" },
    400: { description: "Invalid report" },
    403: { description: "Reports disabled or origin refused" },
    408: { description: "Timed out reading report" },
    413: { description: "Report too large" },
    415: { description: "Expected JSON" },
    429: { description: "Reporting limit exceeded" },
  },
});

export function registerBrowserErrors(app: Api, origin: string | undefined) {
  // Register documentation separately: never let an eager OpenAPI body parser consume the bounded stream first.
  app.openAPIRegistry.registerPath(browserErrorRoute);
  app.post(browserErrorPath, browserErrorReporter<AppEnv>({ logger: log, origin }));
}
