import { expect, test } from "bun:test";
import { Glob } from "bun";
import { dirname, join, relative } from "node:path";

const root = join(import.meta.dir, "../../packages/core/src");
// Contracts may describe musical types. Musical code never depends on them.
const contracts = ["api", "report"];

test("the musical core depends only on zod and itself", async () => {
  for await (const file of new Glob("**/*.ts").scan(root)) {
    const source = await Bun.file(join(root, file)).text();
    for (const [, target] of source.matchAll(/^(?:import|export|\}).*\bfrom\s+["']([^"']+)["']/gm)) {
      if (target === "zod") continue;
      expect(target, file).toStartWith(".");
      const path = relative(root, join(root, dirname(file), target));
      expect(path, file).not.toStartWith("..");
      if (!contracts.includes(file.replace(".ts", ""))) expect(contracts, file).not.toContain(path);
    }
  }
});
