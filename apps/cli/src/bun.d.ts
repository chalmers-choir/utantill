// The CLI runs on Bun, which parses YAML natively.
declare const Bun: { YAML: { parse(text: string): unknown } };
