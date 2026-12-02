export type Edit = { find: string; replace: string };

export type ApplyEditsResult =
  | { ok: true; source: string }
  | { ok: false; error: string };

export function applyEdits(source: string, edits: Edit[]): ApplyEditsResult {
  let current = source;
  for (let i = 0; i < edits.length; i++) {
    const edit = edits[i]!;
    if (!edit.find) {
      return { ok: false, error: `Edit ${i + 1}: find string is empty` };
    }
    const count = countOccurrences(current, edit.find);
    if (count !== 1) {
      return {
        ok: false,
        error: `Edit ${i + 1}: find matched ${count} times (expected exactly 1)`,
      };
    }
    current = current.replace(edit.find, edit.replace);
  }
  return { ok: true, source: current };
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = 0;
  while (true) {
    index = haystack.indexOf(needle, index);
    if (index === -1) return count;
    count++;
    index += needle.length;
  }
}
