import { expect, test } from "bun:test";
import { findUnbundledImports } from "./checkBundle";

test("reports packages that would have to come from node_modules", () => {
  const source = `
    import { Effect } from "effect";
    import * as yauzl from "yauzl";
    import { pipe } from "effect/Function";
  `;

  expect(findUnbundledImports(source)).toEqual([
    "effect",
    "effect/Function",
    "yauzl",
  ]);
});

test("accepts electron, node builtins and relative chunks", () => {
  const source = `
    import { app } from "electron";
    import { join } from "node:path";
    import fs from "fs";
    import { readFile } from "fs/promises";
    import "./chunk-abc.js";
    const os = require("os");
  `;

  expect(findUnbundledImports(source)).toEqual([]);
});

test("ignores import examples inside bundled doc comments", () => {
  const source = `
    /**
     * @example
     * import { Either } from "effect"
     */
    export const x = 1;
  `;

  expect(findUnbundledImports(source)).toEqual([]);
});
