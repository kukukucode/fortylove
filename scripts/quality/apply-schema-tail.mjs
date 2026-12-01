import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

const directory = new URL("../../supabase/migrations/", import.meta.url);
const baseline = new Set(
  readFileSync(new URL("../../supabase/schema-baseline.txt", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter(Boolean),
);
const migrations = readdirSync(directory).filter((name) => name.endsWith(".sql")).sort();
const baselineEnd = [...baseline].sort().at(-1);
if (!baselineEnd) throw new Error("The schema baseline is empty.");
for (const name of baseline) {
  if (!migrations.includes(name)) throw new Error(`Baseline migration is missing: ${name}`);
}
const remaining = migrations.filter((name) => !baseline.has(name));
if (remaining.some((name) => name < baselineEnd)) {
  throw new Error("A migration predates the schema baseline. Review its position in the upgrade sequence.");
}

if (process.argv.includes("--list")) {
  for (const name of remaining) console.log(name);
} else {
  if (!["localhost", "127.0.0.1"].includes(process.env.PGHOST) ||
      !["fortylove_test", "fortylove_quality"].includes(process.env.PGDATABASE)) {
    throw new Error("This script requires an isolated local Fortylove test database.");
  }
  for (const name of remaining) {
    console.log(`Applying ${name}`);
    execFileSync(process.env.PSQL_BIN || "psql", ["-X", "-v", "ON_ERROR_STOP=1", "-f", `supabase/migrations/${name}`], {
      env: { ...process.env, PGCLIENTENCODING: "UTF8" },
      stdio: "inherit",
    });
  }
}
