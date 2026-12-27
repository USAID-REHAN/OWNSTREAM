/** Words that say nothing about where a text comes from. */
const COMMON = new Set('about after also been before between contains content contents each file files from have here important into main more most note notes only other point points should some summary text than that their them then there these they this three were what when which will with write written your'.split(' '));
/** A note has to share this many words with a file before it counts as being about it. */
const SHARED_WORDS = 2;

/**
 * How many of the files that were read come back in a note. A small model sometimes saves a sentence like
 * "Meeting summary goes here" in place of the summary. Words of the instruction and of the file names do not
 * count, because they are in such a sentence too.
 */
export function filesCovered(note: string, files: ReadonlyMap<string, string>, instruction: string): number {
  const ignore = new Set([...words(instruction), ...[...files.keys()].flatMap((name) => [...words(name)])]);
  const inNote = words(note);
  let covered = 0;
  for (const text of files.values()) {
    const own = [...words(text)].filter((word) => !ignore.has(word));
    const shared = own.filter((word) => inNote.has(word)).length;
    // A file with hardly any words of its own cannot be judged.
    if (own.length <= SHARED_WORDS || shared >= SHARED_WORDS) covered += 1;
  }
  return covered;
}

function words(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{N}+|\p{L}{4,}/gu) ?? []).filter((word) => !COMMON.has(word)));
}

/** Models like to put a whole text into a code block. */
export function withoutFence(text: string): string {
  return /^```[a-z]*\n([\s\S]*?)\n?```$/i.exec(text.trim())?.[1] ?? text.trim();
}
