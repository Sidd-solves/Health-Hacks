/** Loads fictional case fixtures from data/fictional/cases (validated). */
import fs from "node:fs";
import path from "node:path";
import { CaseManifest, Labels, type FixtureDocument } from "./fixtureSchema";

// The fixtures ship via outputFileTracingIncludes (next.config.ts), so these lookups opt out of tracing.
export const CASES_DIR = () => process.env.CARETHREAD_CASES_DIR || path.join(process.cwd(), "data", "fictional", "cases");

export interface LoadedCase {
  manifest: CaseManifest;
  labels: Labels | null;
  dir: string;
  text(doc: FixtureDocument): string;
}

export function listCaseIds(): string[] {
  const dir = CASES_DIR();
  if (!fs.existsSync(/*turbopackIgnore: true*/ dir)) return [];
  return fs
    .readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(/*turbopackIgnore: true*/ dir, d.name, "case.json")))
    .map((d) => d.name)
    .sort();
}

export function loadCase(caseId: string): LoadedCase {
  if (!/^[a-z0-9-]+$/.test(caseId)) throw new Error(`Invalid case id ${caseId}`);
  const dir = path.join(/*turbopackIgnore: true*/ CASES_DIR(), caseId);
  const manifest = CaseManifest.parse(JSON.parse(fs.readFileSync(path.join(/*turbopackIgnore: true*/ dir, "case.json"), "utf8")));
  const lp = path.join(/*turbopackIgnore: true*/ dir, "labels.json");
  const labels = fs.existsSync(lp) ? Labels.parse(JSON.parse(fs.readFileSync(lp, "utf8"))) : null;
  return {
    manifest,
    labels,
    dir,
    text(doc) {
      const p = path.resolve(/*turbopackIgnore: true*/ dir, doc.file);
      if (!p.startsWith(path.resolve(/*turbopackIgnore: true*/ dir))) throw new Error("Fixture path escapes its case directory");
      return fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    },
  };
}

export function loadAllCases(): LoadedCase[] {
  return listCaseIds().map(loadCase);
}

/** Find an inject-able fixture document by its fixtureId across all cases. */
export function findFixtureDocument(fixtureId: string): { kase: LoadedCase; doc: FixtureDocument } | null {
  for (const kase of loadAllCases()) {
    const doc = kase.manifest.documents.find((d) => d.fixtureId === fixtureId);
    if (doc) return { kase, doc };
  }
  return null;
}
