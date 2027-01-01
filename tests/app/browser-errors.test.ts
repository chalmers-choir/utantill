import { expect, spyOn, test } from "bun:test";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { log } from "../../apps/api/src/log";

const browserErrorPath = "/api/browser-errors";
const origin = "https://utantill.example";
const report = JSON.stringify({ kind: "ReferenceError", asset: 42, line: 2, column: 3 });

test("guest browser reports use the configured origin, shared validation and the app logger", async () => {
  const logged = spyOn(log, "error");
  try {
    const app = createAuthenticatedApp(undefined, undefined, undefined, origin);
    const send = (body = report, headers: Record<string, string> = {}) =>
      app.request(browserErrorPath, {
        method: "POST",
        body,
        headers: { Origin: origin, "Content-Type": "application/json", ...headers },
      });
    expect((await send(report, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await send(report, { "Sec-Fetch-Site": "same-site" })).status).toBe(403);
    expect((await send(report, { "Content-Type": "text/plain" })).status).toBe(415);
    expect((await send(JSON.stringify({ kind: "Error", message: "test private data" }))).status).toBe(400);
    expect((await send("x".repeat(1025))).status).toBe(413);
    expect(logged).not.toHaveBeenCalled();
    const accepted = await send();
    expect(accepted.status).toBe(204);
    expect(accepted.headers.get("Cache-Control")).toBe("no-store");
    expect(logged.mock.calls).toEqual([["browser.error", { kind: "ReferenceError", asset: 42, line: 2, column: 3 }]]);
    const disabled = createAuthenticatedApp();
    expect(
      (
        await disabled.request(browserErrorPath, {
          method: "POST",
          body: report,
          headers: { Origin: origin, "Content-Type": "application/json" },
        })
      ).status,
    ).toBe(403);
    expect(logged.mock.calls).toHaveLength(1);
    expect((await app.request("/api/setlists")).status).toBe(401);
    expect((await app.request(browserErrorPath)).status).toBe(401);
  } finally {
    logged.mockRestore();
  }
});
