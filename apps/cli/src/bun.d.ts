// The CLI runs on Bun, which parses YAML and speaks PostgreSQL natively.
type BunSQL = {
  <T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  close(): Promise<void>;
};
declare const Bun: { YAML: { parse(text: string): unknown }; SQL: new (url: string) => BunSQL };
