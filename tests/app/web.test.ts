import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAuthenticatedApp } from "../../apps/api/src/auth/routes";
import { serveWeb } from "../../apps/api/src/serve";

const root = mkdtempSync(join(tmpdir(), "utantill-web-"));
const script = "console.log('la');".repeat(500);
mkdirSync(join(root, "assets"));
await Bun.write(join(root, "index.html"), "<title>Utantill</title>");
await Bun.write(join(root, "assets/index-abc123.js"), script);
const app = createAuthenticatedApp();
serveWeb(app, root);
afterAll(() => rmSync(root, { recursive: true }));

test("browsers keep hashed files, and ask again for the page that names them", async () => {
  const cached = async (path: string) => (await app.request(path)).headers.get("cache-control");
  expect(await cached("/assets/index-abc123.js")).toBe("public, max-age=31536000, immutable");
  for (const page of ["/", "/library", "/assets/index-gone.js"]) expect(await cached(page)).toBe("no-cache");
  expect(await cached("/api/auth/session")).toBe("private, no-store");
});

test("scripts are compressed", async () => {
  const response = await app.request("/assets/index-abc123.js", {
    headers: { "accept-encoding": "gzip" },
  });
  expect(response.headers.get("content-encoding")).toBe("gzip");
  expect(new TextDecoder().decode(Bun.gunzipSync(await response.arrayBuffer()))).toBe(script);
});

test("the music font has every symbol the app draws", async () => {
  const source = new URL("../../apps/web/src/", import.meta.url).pathname;
  const css = await Bun.file(source + "shared/music/music.css").text();
  const ranges = [...css.matchAll(/U\+(\w+)(?:-(\w+))?/g)].map(([, first, last]) => [
    parseInt(first, 16),
    parseInt(last ?? first, 16),
  ]);
  const drawn = new Set<number>();
  for await (const file of new Bun.Glob("**/*.{ts,tsx}").scan(source)) {
    const text = await Bun.file(source + file).text();
    for (const [, hex] of text.matchAll(/(?:\\u|0x)(e[0-9a-f]{3})\b/gi)) drawn.add(parseInt(hex, 16));
    for (const [symbol] of text.matchAll(/[\ue000-\uf8ff]/g)) drawn.add(symbol.charCodeAt(0));
  }
  expect(drawn.size).toBeGreaterThan(20);
  expect([...drawn].filter((symbol) => !ranges.some(([first, last]) => first <= symbol && symbol <= last))).toEqual([]);
});
