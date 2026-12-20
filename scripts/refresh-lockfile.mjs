// Run `npm run lock` after changing dependencies.
// npm drops the optional packages of other platforms from the lockfile when it can see an existing
// lockfile or node_modules (npm/cli#4828), which breaks CI and Docker on Linux. Resolving in an
// empty folder avoids that.
import { execSync } from "node:child_process";
import { cpSync, globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "stockpilot-lock-"));
try {
  for (const file of ["package.json", ...globSync("{packages,apps}/*/package.json")]) {
    cpSync(file, join(dir, file));
  }
  execSync("npm install --package-lock-only --no-audit --no-fund", { cwd: dir, stdio: "inherit" });

  const lockfile = join(dir, "package-lock.json");
  const names = Object.keys(JSON.parse(readFileSync(lockfile, "utf8")).packages);
  for (const platform of ["linux-x64-gnu", "win32-x64-msvc"]) {
    if (!names.includes(`node_modules/@rolldown/binding-${platform}`)) {
      throw new Error(`The new lockfile has no ${platform} packages; keeping the old one`);
    }
  }
  cpSync(lockfile, "package-lock.json");
  console.log(`Lockfile refreshed: ${names.length} packages. Now run: npm ci`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
