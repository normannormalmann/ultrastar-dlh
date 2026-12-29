import { expect, test } from "bun:test";
import { throttleProgress } from "./progressThrottle.ts";

test("sends at most one value per interval, but every new phase", () => {
  let time = 1000;
  const sent: string[] = [];
  const report = throttleProgress<{ phase: string; n: number }>(
    (p) => sent.push(`${p.phase}${p.n}`),
    100,
    () => time,
  );
  report({ phase: "a", n: 0 });
  report({ phase: "a", n: 1 });
  time += 99;
  report({ phase: "a", n: 2 });
  time += 1;
  report({ phase: "a", n: 3 });
  report({ phase: "b", n: 0 });
  report({ phase: "b", n: 1 });
  expect(sent).toEqual(["a0", "a3", "b0"]);
});
