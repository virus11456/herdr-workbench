import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSystemdEnvironment, homeFromSystemdEnvironment} from './systemd-env.mjs';

test('homeFromSystemdEnvironment reads HOME as the first token', () => {
  assert.equal(homeFromSystemdEnvironment('HOME=/home/hatch PATH=/usr/bin:/bin'), '/home/hatch');
});
test('homeFromSystemdEnvironment reads HOME in the middle of several tokens', () => {
  assert.equal(
    homeFromSystemdEnvironment('HERDR_WORKBENCH_HOME=/home/hatch/.config/herdr-workbench PATH=/usr/bin HOME=/home/hatch'),
    '/home/hatch');
});
test('homeFromSystemdEnvironment returns undefined when HOME is missing', () => {
  assert.equal(homeFromSystemdEnvironment('PATH=/usr/bin:/bin'), undefined);
  assert.equal(homeFromSystemdEnvironment(''), undefined);
  assert.equal(homeFromSystemdEnvironment(null), undefined);
});
test('homeFromSystemdEnvironment returns a near-miss path verbatim so strict equality rejects it', () => {
  const home = homeFromSystemdEnvironment('HOME=/home/hatch2');
  assert.equal(home, '/home/hatch2');
  assert.notEqual(home, '/home/hatch');
});
test('homeFromSystemdEnvironment ignores a name that only ends in HOME', () => {
  assert.equal(homeFromSystemdEnvironment('XHOME=/home/hatch'), undefined);
  assert.equal(homeFromSystemdEnvironment('XHOME=/wrong HOME=/home/hatch'), '/home/hatch');
});
test('homeFromSystemdEnvironment ignores HOME= inside another variable\'s quoted value', () => {
  assert.equal(homeFromSystemdEnvironment('MSG="see HOME=/home/hatch"'), undefined);
  assert.equal(homeFromSystemdEnvironment('MSG="see HOME=/home/hatch" HOME=/home/real'), '/home/real');
  assert.equal(homeFromSystemdEnvironment('MSG="see HOME=/wrong" HOME=/home/hatch'), '/home/hatch');
});
test('homeFromSystemdEnvironment lets the last repeated HOME win', () => {
  assert.equal(homeFromSystemdEnvironment('HOME=/wrong HOME=/home/hatch'), '/home/hatch');
  assert.equal(homeFromSystemdEnvironment('HOME=/home/hatch HOME=/wrong'), '/wrong');
});
test('homeFromSystemdEnvironment unwraps a quoted HOME value', () => {
  assert.equal(homeFromSystemdEnvironment('HOME="/home/hatch"'), '/home/hatch');
});
test('parseSystemdEnvironment keeps quoted spaces inside one value and strips the quotes', () => {
  const assignments = parseSystemdEnvironment('MSG="a b c" X=1 EMPTY=""');
  assert.equal(assignments.get('MSG'), 'a b c');
  assert.equal(assignments.get('X'), '1');
  assert.equal(assignments.get('EMPTY'), '');
  assert.equal(assignments.has('HOME'), false);
});
test('parseSystemdEnvironment skips tokens without an assignment', () => {
  const assignments = parseSystemdEnvironment('stray HOME=/home/hatch');
  assert.deepEqual([...assignments.keys()], ['HOME']);
});
test('parseSystemdEnvironment keeps single-quoted spaces inside one value and strips the quotes', () => {
  const assignments = parseSystemdEnvironment("MSG='a b c' X=1");
  assert.equal(assignments.get('MSG'), 'a b c');
  assert.equal(assignments.get('X'), '1');
});
test('homeFromSystemdEnvironment unwraps a single-quoted HOME value', () => {
  assert.equal(homeFromSystemdEnvironment("HOME='/home/hatch'"), '/home/hatch');
  assert.equal(homeFromSystemdEnvironment("HOME='/home/ha tch'"), '/home/ha tch');
});
test('parseSystemdEnvironment mixes single and double quotes, each literal inside the other', () => {
  const assignments = parseSystemdEnvironment(`A="x y" B='p q' C='say "hi" now' D="it's fine"`);
  assert.equal(assignments.get('A'), 'x y');
  assert.equal(assignments.get('B'), 'p q');
  assert.equal(assignments.get('C'), 'say "hi" now');
  assert.equal(assignments.get('D'), "it's fine");
});
test('parseSystemdEnvironment concatenates quoted segments adjacent to unquoted text', () => {
  const assignments = parseSystemdEnvironment(`MSG=a'b c'd NOTE="x"'y'z`);
  assert.equal(assignments.get('MSG'), 'ab cd');
  assert.equal(assignments.get('NOTE'), 'xyz');
  assert.equal(homeFromSystemdEnvironment("HOME=/home/'ha tch'"), '/home/ha tch');
});
test('parseSystemdEnvironment treats an empty single-quoted string as an empty value', () => {
  const assignments = parseSystemdEnvironment("EMPTY='' X=1");
  assert.equal(assignments.get('EMPTY'), '');
  assert.equal(assignments.get('X'), '1');
  assert.equal(parseSystemdEnvironment("MSG=''x").get('MSG'), 'x');
});
test('parseSystemdEnvironment treats backslashes inside single quotes as literal characters', () => {
  assert.equal(parseSystemdEnvironment(String.raw`MSG='a\b'`).get('MSG'), String.raw`a\b`);
  assert.equal(parseSystemdEnvironment(String.raw`MSG='a\'b'`).get('MSG'), String.raw`a\b`);
});
test('parseSystemdEnvironment runs an unclosed single quote to the end without throwing', () => {
  assert.equal(parseSystemdEnvironment("MSG='abc").get('MSG'), 'abc');
  assert.equal(homeFromSystemdEnvironment("HOME='/home/hatch"), '/home/hatch');
  assert.equal(homeFromSystemdEnvironment("MSG='see HOME=/wrong HOME=/home/hatch"), undefined);
});
test('homeFromSystemdEnvironment ignores HOME= inside another variable\'s single-quoted value', () => {
  assert.equal(homeFromSystemdEnvironment("MSG='see HOME=/home/hatch'"), undefined);
  assert.equal(homeFromSystemdEnvironment("MSG='see HOME=/home/hatch' HOME=/home/real"), '/home/real');
  assert.equal(homeFromSystemdEnvironment("MSG='see HOME=/wrong' HOME=/home/hatch"), '/home/hatch');
});
