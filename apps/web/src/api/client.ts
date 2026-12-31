import { client } from "./generated/client.gen";

client.setConfig({
  baseUrl: typeof window === "undefined" ? "" : window.location.origin,
  credentials: "same-origin",
});

export * from "./generated/sdk.gen";
