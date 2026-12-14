import fs from 'node:fs';

// Read only the tail of a (possibly large) append-only log file.
// Returns the last `maxLines` lines with the same semantics as
// readFileSync(file, 'utf8').trim().split('\n').slice(-maxLines):
// trailing whitespace (including blank lines) at end of file is trimmed
// away, and a partial first segment (when the read window starts mid-line)
// is dropped. Only the chunks needed to cover the requested lines are read
// from disk: the read loop stops on the number of lines that survive
// end-trimming, not on the raw newline count, so a run of trailing blank
// lines cannot eat the window's line budget.
export function tailLines(file, maxLines, { chunkSize = 64 * 1024 } = {}) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    if (!size || maxLines <= 0) return [];
    let position = size;
    const chunks = [];
    // Lines in the accumulated window that survive the reference semantics:
    // drop the partial first segment (window starts mid-file), trim the end,
    // then count. Recomputed per chunk; windows stay small in practice.
    const survivingLines = () => {
      let text = Buffer.concat(chunks).toString('utf8');
      if (position > 0) {
        const firstNewline = text.indexOf('\n');
        text = firstNewline === -1 ? '' : text.slice(firstNewline + 1);
      }
      text = text.trimEnd();
      return text === '' ? 0 : text.split('\n').length;
    };
    while (position > 0 && survivingLines() < maxLines) {
      const length = Math.min(chunkSize, position);
      position -= length;
      const buffer = Buffer.alloc(length);
      fs.readSync(fd, buffer, 0, length, position);
      chunks.unshift(buffer);
    }
    let text = Buffer.concat(chunks).toString('utf8');
    if (position === 0) {
      // Whole file read: match trim() semantics of the previous full read.
      text = text.trim();
      return text === '' ? [] : text.split('\n').slice(-maxLines);
    }
    const firstNewline = text.indexOf('\n');
    text = firstNewline === -1 ? '' : text.slice(firstNewline + 1);
    text = text.trimEnd();
    return text === '' ? [] : text.split('\n').slice(-maxLines);
  } finally {
    fs.closeSync(fd);
  }
}

// Whole-file membership test on raw bytes, without splitting or parsing.
// Used for append-only dedup checks where the needle is a serialized field
// fragment produced by JSON.stringify (quotes inside string values are
// escaped there, so the raw fragment cannot occur inside a value).
export function fileContains(file, needle) {
  return fs.readFileSync(file).includes(Buffer.from(needle, 'utf8'));
}
