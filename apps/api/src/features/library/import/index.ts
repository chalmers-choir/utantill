import type { ImportOverrides, ImportResult } from "@utantill/core/api";

// Placeholder: the staged importer replaces this. Reads a source bundle (a ZIP
// or a single MusicXML/MXL file, already wrapped in a ZIP by the caller) and
// returns the written score, asset checks and the decisions made.
export async function importBundle(_zip: Uint8Array, _overrides: ImportOverrides = {}): Promise<ImportResult> {
  throw new Error("Importer not implemented yet.");
}
