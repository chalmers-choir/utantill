import { TokenVerificationError } from "@chalmers-choir/api";
import { readRemoteCommandRequest, RemoteCommandRejection } from "@chalmers-choir/maintenance/commands";
import { describeDiagnostics, type ReadDiagnosticDescriptor } from "@chalmers-choir/maintenance/diagnostics";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { OpsReceiver } from "./receiver";
import { isStorageCleanupRequest, storageCleanupId, storageCleanupRoute } from "./maintenance";

const environments = ["development", "staging", "production"] as const;
const descriptors = [
  {
    id: "storage",
    label: "Managed files",
    description: "Live and non-live managed rows, cleanup eligibility and deferred retries.",
    effect: "read",
    environments,
  },
  {
    id: "storage-inventory",
    label: "Bucket inventory",
    description: "Bounded, approximate bucket counts and bytes; partial scans report observed totals.",
    effect: "read",
    environments,
  },
] satisfies readonly ReadDiagnosticDescriptor[];

const runtime = z.object({ appId: z.literal("utantill"), environment: z.enum(environments), version: z.string() });
const observation = z.object({ feature: z.string(), checkedAt: z.string(), reuseMs: z.number().optional() });
const checkSchema = z.discriminatedUnion("state", [
  observation.extend({ state: z.literal("off") }),
  observation.extend({ state: z.literal("ok"), durationMs: z.number() }),
  observation.extend({ state: z.literal("failed"), durationMs: z.number(), reason: z.enum(["timeout", "error"]) }),
]);
const diagnosticsSchema = z.array(
  z.object({
    id: z.string(),
    label: z.string(),
    description: z.string(),
    effect: z.literal("read"),
    environments: z.array(z.enum(environments)).readonly(),
    parameters: z.tuple([]).readonly(),
  }),
);
const resultSchema = z.union([
  z.object({
    state: z.enum(["ok", "partial"]),
    checkedAt: z.string(),
    values: z.record(z.string(), z.union([z.number(), z.boolean(), z.null()])),
  }),
  z.object({ state: z.literal("unavailable"), checkedAt: z.string() }),
]);
const maintenanceCatalogSchema = z.object({
  runtime,
  commands: z
    .array(
      z.object({
        id: z.string(),
        group: z.string(),
        label: z.string(),
        effect: z.enum(["read", "write"]),
        change: z.string().optional(),
        destructive: z.boolean(),
        environments: z.array(z.enum(environments)).readonly(),
        parameters: z.tuple([]).readonly(),
        metricKeys: z.array(z.string()).readonly(),
      }),
    )
    .readonly(),
});
const commandRequestSchema = z.strictObject({
  requestId: z.uuidv4(),
  expectedVersion: z.string(),
  actorId: z.string().regex(/^github:[1-9][0-9]{0,19}$/),
});
const execution = z.object({
  runtime,
  commandId: z.literal(storageCleanupId),
  requestId: z.uuidv4(),
  startedAt: z.string(),
  reportedAt: z.string(),
});
const commandResultSchema = z.union([
  execution.extend({
    outcome: z.enum(["succeeded", "partial", "failed"]),
    values: z.object({
      deleted: z.number().int().nonnegative(),
      failed: z.number().int().nonnegative(),
    }),
  }),
  execution.extend({ outcome: z.literal("unknown") }),
]);
const commandErrorSchema = z.object({
  code: z.enum([
    "invalid-request",
    "not-found",
    "version-mismatch",
    "request-conflict",
    "busy",
    "capacity",
    "audit-unavailable",
  ]),
});
const errorSchema = z.object({
  code: z.enum([
    "invalid_token",
    "insufficient_scope",
    "hub_unavailable",
    "diagnostics_disabled",
    "not_found",
    "method_not_allowed",
  ]),
});
const json = <T extends z.ZodType>(schema: T, description: string) => ({
  description,
  content: { "application/json": { schema } },
});
const failures = {
  401: json(errorSchema, "Missing or invalid service bearer token"),
  403: json(errorSchema, "Missing diagnostics scope"),
  503: json(errorSchema, "Hub verification or diagnostics unavailable"),
};

export function opsRoutes(receiver?: OpsReceiver) {
  const routes = new OpenAPIHono<{ Variables: { receiver: OpsReceiver; verifiedServiceId: string } }>();
  routes.openAPIRegistry.registerComponent("securitySchemes", "opsBearer", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "Hub-issued machine token scoped to api:utantill.diagnostics.read",
  });
  routes.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (!receiver) return c.json({ code: "diagnostics_disabled" }, 503);
    const cleanup = isStorageCleanupRequest(c.req.method, c.req.path);
    if (c.req.method !== "GET" && !cleanup) {
      c.header("Allow", "GET");
      return c.json({ code: "method_not_allowed" }, 405);
    }
    try {
      const verify = cleanup ? receiver.verifyStorageCleanup : receiver.verify;
      const { clientId } = await verify(c.req.header("Authorization") ?? null);
      if (cleanup) c.set("verifiedServiceId", clientId);
    } catch (error) {
      const code = error instanceof TokenVerificationError ? error.code : "hub_unavailable";
      if (code === "invalid_token") {
        c.header("WWW-Authenticate", 'Bearer error="invalid_token"');
        return c.json({ code }, 401);
      }
      if (code === "insufficient_scope") return c.json({ code }, 403);
      return c.json({ code }, 503);
    }
    c.set("receiver", receiver);
    return next();
  });

  const security = [{ opsBearer: [] }];
  routes.openapi(
    createRoute({
      method: "get",
      path: "/feature-health",
      operationId: "getOpsFeatureHealth",
      summary: "Observe application feature health",
      security,
      responses: { 200: json(z.object({ runtime, checks: z.array(checkSchema) }), "Current checks"), ...failures },
    }),
    async (c) => {
      const { runtime, checks } = c.get("receiver");
      return c.json({ runtime, checks: await checks() }, 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/diagnostics",
      operationId: "getOpsDiagnostics",
      summary: "List supported read-only diagnostics",
      security,
      responses: {
        200: json(z.object({ runtime, diagnostics: diagnosticsSchema }), "Diagnostic catalog"),
        ...failures,
      },
    }),
    (c) => {
      const { runtime } = c.get("receiver");
      return c.json({ runtime, diagnostics: describeDiagnostics(descriptors, runtime.environment) }, 200);
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/diagnostics/{id}",
      operationId: "getOpsDiagnostic",
      summary: "Run one read-only diagnostic",
      security,
      request: { params: z.object({ id: z.string() }) },
      responses: {
        200: json(z.object({ runtime, result: resultSchema }), "Diagnostic result"),
        ...failures,
        404: json(errorSchema, "Unknown diagnostic"),
      },
    }),
    async (c) => {
      const { runtime, diagnostics } = c.get("receiver");
      switch (c.req.valid("param").id) {
        case "storage":
          return c.json({ runtime, result: await diagnostics.storage() }, 200);
        case "storage-inventory":
          return c.json({ runtime, result: await diagnostics.inventory() }, 200);
        default:
          return c.json({ code: "not_found" as const }, 404);
      }
    },
  );
  routes.openapi(
    createRoute({
      method: "get",
      path: "/maintenance",
      operationId: "getOpsMaintenance",
      summary: "List permitted remote maintenance commands",
      security,
      responses: { 200: json(maintenanceCatalogSchema, "Maintenance command catalog"), ...failures },
    }),
    (c) => {
      const { runtime, commands } = c.get("receiver");
      return c.json({ runtime, commands: commands.catalog().commands }, 200);
    },
  );
  routes.openAPIRegistry.registerComponent("securitySchemes", "opsStorageCleanupBearer", {
    type: "http",
    scheme: "bearer",
    bearerFormat: "JWT",
    description: "Hub-issued machine token scoped to api:utantill.maintenance.storage-cleanup.run",
  });
  // Register the documented request without the automatic body validator. The shared reader
  // enforces the strict body size/deadline after the endpoint-specific machine verifier.
  routes.openAPIRegistry.registerPath({
    method: "post",
    path: storageCleanupRoute,
    operationId: "runOpsStorageCleanup",
    summary: "Reclaim eligible managed files",
    security: [{ opsStorageCleanupBearer: [] }],
    request: { body: { required: true, content: { "application/json": { schema: commandRequestSchema } } } },
    responses: {
      200: json(commandResultSchema, "Reported command outcome"),
      ...failures,
      400: json(commandErrorSchema, "Malformed or oversized command request"),
      404: json(commandErrorSchema, "Command not available"),
      409: json(commandErrorSchema, "Version mismatch, conflict or busy"),
      503: json(z.union([errorSchema, commandErrorSchema]), "Verification, diagnostics, audit or capacity unavailable"),
    },
  });
  routes.post(storageCleanupRoute, async (c) => {
    try {
      const request = await readRemoteCommandRequest(c.req.raw);
      return c.json(await c.get("receiver").commands.execute(storageCleanupId, request, c.get("verifiedServiceId")));
    } catch (error) {
      if (error instanceof RemoteCommandRejection) return c.json({ code: error.reason }, error.status);
      throw error;
    }
  });
  routes.all("*", (c) => c.json({ code: "not_found" }, 404));
  return routes;
}
