import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { tailLines, fileContains } from './jsonl.mjs';

// Reference semantics of the previous full-file reads:
// readFileSync(file, 'utf8').trim().split('\n').slice(-n)
const reference = (content, n) => {
  const trimmed = content.trim();
  return trimmed === '' ? [] : trimmed.split('\n').slice(-n);
};

function fixture(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-jsonl-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'messages.jsonl');
  fs.writeFileSync(file, content);
  return file;
}

test('tailLines matches full-read semantics across shapes and chunk sizes', t => {
  const cases = [
    '',
    '\n',
    'only\n',
    'no trailing newline',
    'a\nb\nc\n',
    'a\nb\nc',
    'a\n\nb\n\n\n',
    Array.from({ length: 50 }, (_, i) => 'line-' + i).join('\n') + '\n',
    Array.from({ length: 50 }, (_, i) => 'line-' + i).join('\n'),
    Array.from({ length: 37 }, (_, i) => '繁體中文訊息 ' + i + ' ' + '長'.repeat(i % 7)).join('\n') + '\n',
    'x'.repeat(500) + '\n' + 'y'.repeat(500) + '\n' + 'z'.repeat(500),
  ];
  for (const content of cases) {
    const file = fixture(t, content);
    for (const n of [1, 3, 10, 300]) {
      for (const chunkSize of [16, 64, 4096]) {
        assert.deepEqual(tailLines(file, n, { chunkSize }), reference(content, n),
          `n=${n} chunk=${chunkSize} content=${JSON.stringify(content.slice(0, 40))}…`);
      }
    }
  }
});

test('tailLines partial window is not eaten by trailing blank lines', t => {
  // Deterministic repro: newline budget used to be consumed by the trailing
  // blank run, so the partial-window path returned [] here.
  const lines = Array.from({ length: 50 }, (_, i) => 'line-' + i);
  const file = fixture(t, lines.join('\n') + '\n'.repeat(10));
  assert.deepEqual(tailLines(file, 3, { chunkSize: 16 }), ['line-47', 'line-48', 'line-49']);
});

test('tailLines matches full-read semantics when the tail is whitespace', t => {
  const lines = Array.from({ length: 50 }, (_, i) => 'line-' + i);
  const cases = [
    // Trailing blank-line run longer than the requested window.
    lines.join('\n') + '\n'.repeat(10),
    // Trailing pure-whitespace segment (spaces/tabs between newlines).
    lines.join('\n') + '\n   \n\t \n  ',
    // Trailing whitespace run spanning many chunks.
    lines.join('\n') + '\n' + ' '.repeat(100) + '\n'.repeat(20),
    // Last line carries trailing whitespace, with and without final newline.
    'x'.repeat(200) + '\n' + 'y'.repeat(200) + '\n' + 'last line   ',
    'x'.repeat(200) + '\n' + 'y'.repeat(200) + '\n' + 'last line \t \n',
    // Whitespace-only file and whitespace tail after a single line.
    '   \n\t\n  ',
    'only\n' + ' '.repeat(64),
  ];
  for (const content of cases) {
    const file = fixture(t, content);
    for (const n of [1, 3, 10, 300]) {
      for (const chunkSize of [8, 16, 64]) {
        assert.deepEqual(tailLines(file, n, { chunkSize }), reference(content, n),
          `n=${n} chunk=${chunkSize} tail=${JSON.stringify(content.slice(-30))}`);
      }
    }
  }
});

test('tailLines reads only the tail of a large file', t => {
  const rows = Array.from({ length: 20000 }, (_, i) => JSON.stringify({ i, text: 'row ' + i }));
  const file = fixture(t, rows.join('\n') + '\n');
  const lines = tailLines(file, 300);
  assert.equal(lines.length, 300);
  assert.equal(JSON.parse(lines[0]).i, 20000 - 300);
  assert.equal(JSON.parse(lines.at(-1)).i, 20000 - 1);
  assert.deepEqual(tailLines(file, 5, { chunkSize: 128 }), rows.slice(-5));
});

test('tailLines on a missing file throws ENOENT like readFileSync did', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdr-jsonl-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => tailLines(path.join(dir, 'nope.jsonl'), 10), e => e.code === 'ENOENT');
});

test('fileContains finds serialized fragments anywhere without parsing', t => {
  const key = 'a'.repeat(64);
  const content = [
    JSON.stringify({ kind: 'user', text: 'hello' }),
    JSON.stringify({ kind: 'reply', workerReportKey: key, text: 'report' }),
    JSON.stringify({ kind: 'user', text: 'a "workerReportKey" mention in prose' }),
  ].join('\n') + '\n';
  const file = fixture(t, content);
  assert.equal(fileContains(file, '"workerReportKey":"' + key + '"'), true);
  assert.equal(fileContains(file, '"workerReportKey":"' + 'b'.repeat(64) + '"'), false);
  // The needle with unescaped quotes cannot match inside an escaped string value.
  assert.equal(fileContains(file, '"workerReportKey":"a"'), false);
});
