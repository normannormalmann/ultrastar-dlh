import { expect, test } from "bun:test";
import { createWorkExclusion } from "./workExclusion.ts";

test("the USDB run waits for downloads and the video repair, and they for it", () => {
  const busy = { usdb: false, downloads: false, repair: false };
  const ex = createWorkExclusion({
    usdbBusy: () => busy.usdb,
    downloadsBusy: () => busy.downloads,
    repairBusy: () => busy.repair,
  });
  expect(ex.blockerForUsdb()).toBeNull();
  expect(ex.blockerForDownloads()).toBeNull();
  busy.downloads = true;
  expect(ex.blockerForUsdb()).toBe("downloadsRunning");
  busy.repair = true;
  expect(ex.blockerForUsdb()).toBe("videoRepairRunning");
  busy.usdb = true;
  expect(ex.blockerForDownloads()).toBe("usdbUpdatesRunning");
});
