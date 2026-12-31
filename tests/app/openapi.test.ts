import assert from "node:assert/strict";
import { test } from "bun:test";
import { createApp } from "../../apps/api/src/app";
import { runtimeSettings } from "../../apps/api/src/runtime";

test("the OpenAPI document covers every API route and uses 3.1 syntax", async () => {
  const app = createApp({} as never, runtimeSettings({ NODE_ENV: "test" }).public, undefined, {} as never);
  const text = await (await app.request("/api/openapi.json")).text();
  const document = JSON.parse(text);
  const { openapi, paths } = document;
  const committed = await Bun.file(new URL("../../contracts/openapi.json", import.meta.url)).json();
  assert.deepEqual(document, committed);
  const operations = Object.values<Record<string, { operationId?: string }>>(paths).flatMap(Object.values);
  const operationIds = operations.map((operation) => operation.operationId);
  assert.ok(operationIds.every(Boolean));
  assert.equal(new Set(operationIds).size, operationIds.length);

  assert.equal(openapi, "3.1.0");
  // Version 3.1 replaced these with a "null" type and a number.
  assert.doesNotMatch(text, /"nullable":|"exclusiveM(in|ax)imum":(true|false)/);

  const documented = Object.entries<object>(paths).flatMap(([path, operations]) =>
    Object.keys(operations).map((method) => `${method.toUpperCase()} ${path}`),
  );
  const served = app.routes
    .filter(({ method, path }) => method !== "ALL" && path !== "/api/openapi.json")
    .map(({ method, path }) => `${method} ${path.replace(/:(\w+)/g, "{$1}")}`);
  assert.deepEqual([...new Set(documented)].sort(), [...new Set(served)].sort());
});
