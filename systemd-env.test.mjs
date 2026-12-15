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
