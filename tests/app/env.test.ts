import { expect, test } from "bun:test";
import { readEnv } from "../../apps/api/src/env";

test("settings under their former names still work", () => {
  expect(
    readEnv({ UTANTILL_ORIGIN: "https://utantill.example", UTANTILL_HUB_CLIENT_ID: "utantill", API_PORT: "3001" }),
  ).toMatchObject({ APP_ORIGIN: "https://utantill.example", OIDC_CLIENT_ID: "utantill", PORT: "3001" });
});

test("the current name wins, unless Compose passes it empty", () => {
  expect(readEnv({ PORT: "3000", API_PORT: "3001" }).PORT).toBe("3000");
  expect(readEnv({ PORT: "", API_PORT: "3001" }).PORT).toBe("3001");
});
