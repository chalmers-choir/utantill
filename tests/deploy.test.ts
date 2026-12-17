import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// Vercel serves only real files unless a rewrite says otherwise, so every client
// route has to be rewritten to the app shell or direct links to it return 404.
test("vercel.json sends every client route to the app shell", () => {
  const routes = [...read("../apps/web/src/main.tsx").matchAll(/path: "([^"]+)"/g)]
    .map(([, path]) => path!.replace(/\$\w+/g, "sample"))
    .filter((path) => path !== "/"); // served as the static index.html
  const sources = (JSON.parse(read("../vercel.json")).rewrites as { source: string; destination: string }[])
    .filter((rewrite) => rewrite.destination === "/index.html")
    .map(({ source }) =>
      RegExp(`^${source.replace(/\/:\w+\*/g, "(?:/.*)?").replace(/:\w+/g, "[^/]+")}$`),
    );

  assert.ok(routes.includes("/rehearse/sample"));
  for (const route of routes)
    assert.ok(sources.some((source) => source.test(route)), `${route} has no rewrite in vercel.json`);
});
