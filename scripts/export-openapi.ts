import { createApp, openapiConfig } from "../apps/api/src/app";
import { runtimeSettings } from "../apps/api/src/runtime";

const app = createApp({} as never, runtimeSettings({ NODE_ENV: "test" }).public, undefined, {} as never);
await Bun.write("contracts/openapi.json", JSON.stringify(app.getOpenAPI31Document(openapiConfig), null, 2) + "\n");
