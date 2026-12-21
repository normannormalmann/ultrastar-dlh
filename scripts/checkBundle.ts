import { readdir, readFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import { join } from "node:path";

/**
 * Release guard: the installer ships `out/` without node_modules, so the main
 * and preload bundles may only import Electron and Node builtins. A bare
 * import of anything else still resolves in dev and in the e2e run, and only
 * fails on a user's machine with ERR_MODULE_NOT_FOUND (v1.5.0 - v1.6.1).
 */

const BUNDLE_DIRS = ["out/main", "out/preload"];
const BUNDLE_FILE = /\.(js|mjs|cjs)$/;
const ALLOWED = new Set(["electron", ...builtinModules]);

const isRelative = (specifier: string): boolean =>
  specifier.startsWith(".") || specifier.startsWith("/");

const isAllowed = (specifier: string): boolean =>
  specifier.startsWith("node:") ||
  isRelative(specifier) ||
  ALLOWED.has(specifier) ||
  ALLOWED.has(specifier.split("/")[0] ?? "");

/** Module specifiers the bundle expects to find in node_modules at runtime. */
export const findUnbundledImports = (source: string): string[] => {
  const imports = new Bun.Transpiler({ loader: "js" }).scanImports(source);
  const unbundled = imports
    .map((entry) => entry.path)
    .filter((specifier) => !isAllowed(specifier));
  return [...new Set(unbundled)].sort();
};

const checkDir = async (dir: string): Promise<string[]> => {
  const files = (await readdir(dir)).filter((name) => BUNDLE_FILE.test(name));
  if (files.length === 0) throw new Error(`No bundle found in ${dir}`);
  const problems = await Promise.all(
    files.map(async (name) => {
      const path = join(dir, name);
      const unbundled = findUnbundledImports(await readFile(path, "utf8"));
      return unbundled.map((specifier) => `${path}: "${specifier}"`);
    }),
  );
  return problems.flat();
};

if (import.meta.main) {
  const problems = (await Promise.all(BUNDLE_DIRS.map(checkDir))).flat();
  if (problems.length > 0) {
    console.error(
      "The desktop bundle imports packages the installer does not ship:\n" +
        problems.map((line) => `  ${line}`).join("\n") +
        "\nBundle them (see externalizeDeps in electron.vite.config.ts).",
    );
    process.exit(1);
  }
}
