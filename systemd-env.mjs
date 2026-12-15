// Token-aware parsing of systemd Environment= assignment strings, as printed
// by `systemctl show -p Environment` and `systemctl cat`.
//
// systemd splits assignments on whitespace, but whitespace inside quotes
// belongs to the value and the quotes themselves are removed, so a
// plain regex over the raw string misreads two shapes: a variable whose
// quoted value merely contains text like `HOME=/x` (MSG="see HOME=/x" is one
// MSG assignment, not a HOME assignment), and a name that only ends in the
// wanted name (XHOME= is not HOME=). Parsing token by token avoids both: a
// name counts only at the start of a token, and quoted segments never split
// a token. When a name repeats, the last assignment wins, matching systemd.
// Both double and single quotes group whitespace this way; a quoted segment
// may sit adjacent to unquoted text in the same token and concatenates with
// it. Inside double quotes a backslash escapes the next character; inside
// single quotes there is no escaping — every character is literal until the
// closing quote. An unclosed quote simply runs to the end of the string.
export function parseSystemdEnvironment(text) {
  const assignments = new Map();
  let token = '';
  let inQuotes = false;
  let inSingleQuotes = false;
  let escaped = false;
  let active = false;
  const flush = () => {
    if (!active) return;
    const eq = token.indexOf('=');
    if (eq > 0) assignments.set(token.slice(0, eq), token.slice(eq + 1));
    token = '';
    active = false;
  };
  for (const ch of String(text ?? '')) {
    if (escaped) {
      token += ch;
      escaped = false;
      continue;
    }
    if (inSingleQuotes) {
      if (ch === "'") inSingleQuotes = false;
      else token += ch;
      continue;
    }
    if (inQuotes) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inQuotes = false;
      else token += ch;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      active = true;
    } else if (ch === "'") {
      inSingleQuotes = true;
      active = true;
    } else if (/\s/.test(ch)) {
      flush();
    } else {
      token += ch;
      active = true;
    }
  }
  flush();
  return assignments;
}

// The HOME value from a systemd Environment= string, or undefined when no
// token assigns HOME. Callers compare with strict equality (e.g. against
// os.homedir()); a near-miss path is returned as-is and simply won't match.
export function homeFromSystemdEnvironment(text) {
  return parseSystemdEnvironment(text).get('HOME');
}
