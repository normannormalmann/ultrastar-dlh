/**
 * The library hint list grouped by kind, kept free of React so it can be
 * tested. Duplicate entries have their own block and are left out here.
 */
import type {
  LibraryIssue,
  LibraryIssueCode,
  LibraryMedia,
} from "../../../core/library/inspect.ts";
import type { VideoGapFixResult } from "../../shared/ipcContract.ts";

export type IssueGroupKey =
  | Exclude<LibraryIssueCode, "mediaMissing" | "duplicateEntry">
  | `mediaMissing:${LibraryMedia}`;

export type IssueGroup = {
  key: IssueGroupKey;
  severity: LibraryIssue["severity"];
  issues: LibraryIssue[];
};

/** Within one severity: what blocks a song first, cosmetics last. */
const ORDER: readonly IssueGroupKey[] = [
  "trackedMissing",
  "unreadable",
  "audioMissing",
  "mediaMissing:audio",
  "endMarkerMissing",
  "artistTitleMissing",
  "bpmInvalid",
  "gapInvalid",
  "noteInvalid",
  "noteOverlap",
  "mediaMissing:video",
  "mediaMissing:cover",
  "mediaMissing:background",
  "videoGapUnshifted",
  "videoGapUnfixable",
  "songFileAmbiguous",
];

const keyOf = (issue: LibraryIssue): IssueGroupKey | null => {
  if (issue.code === "duplicateEntry") return null;
  if (issue.code === "mediaMissing")
    return `mediaMissing:${issue.media ?? "audio"}`;
  return issue.code;
};

/** Errors first, then warnings; a group is an error if any of its rows is. */
export const groupIssues = (issues: readonly LibraryIssue[]): IssueGroup[] => {
  const groups = new Map<IssueGroupKey, IssueGroup>();
  for (const issue of issues) {
    const key = keyOf(issue);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) {
      group.issues.push(issue);
      if (issue.severity === "error") group.severity = "error";
    } else groups.set(key, { key, severity: issue.severity, issues: [issue] });
  }
  const rank = (group: IssueGroup): number =>
    (group.severity === "error" ? 0 : ORDER.length) + ORDER.indexOf(group.key);
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
};

/** The song folder of a finding: the folder its file lies in. */
export const songDirOf = (issue: LibraryIssue): string =>
  issue.songDir ?? issue.file.replace(/[\\/][^\\/]*$/, "");

export const songDirsOf = (issues: readonly LibraryIssue[]): string[] => [
  ...new Set(issues.map(songDirOf)),
];

/** What "fix simple overlaps" would change, for its confirmation. */
export const fixableOverlaps = (
  issues: readonly LibraryIssue[],
): { notes: number; songDirs: string[] } => {
  const fixable = issues.filter(
    (issue) => issue.code === "noteOverlap" && issue.fixable,
  );
  return { notes: fixable.length, songDirs: songDirsOf(fixable) };
};

/** After the repair: the fixable overlaps of the changed folders are gone. */
export const withoutFixedOverlaps = (
  issues: readonly LibraryIssue[],
  fixedDirs: readonly string[],
): LibraryIssue[] => {
  const fixed = new Set(fixedDirs);
  return issues.filter(
    (issue) =>
      !(
        issue.code === "noteOverlap" &&
        issue.fixable &&
        fixed.has(songDirOf(issue))
      ),
  );
};

/** After the video offset repair: the hints of the fixed folders are gone. */
export const withoutFixedVideoGaps = (
  issues: readonly LibraryIssue[],
  fixedDirs: readonly string[],
): LibraryIssue[] => {
  const fixed = new Set(fixedDirs);
  return issues.filter(
    (issue) =>
      !(issue.code === "videoGapUnshifted" && fixed.has(songDirOf(issue))),
  );
};

/**
 * What a video offset repair did: how many songs were really changed, which
 * folders have nothing pending any more, and which were left as they are.
 */
export const videoGapOutcome = (results: readonly VideoGapFixResult[]) => ({
  fixed: results.filter((r) => r.ok && !r.unchanged).length,
  settled: results.filter((r) => r.ok).map((r) => r.songDir),
  failures: results.filter((r) => !r.ok),
});
