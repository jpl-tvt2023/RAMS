// One Connector per install: a second `run` for the same log folder leaves.
const path = require('path');
const os = require('os');
const { holdInstanceLock, pipeName } = require('../src/instanceLock');

const winOnly = process.platform === 'win32' ? test : test.skip;

describe('instance lock', () => {
  test('one pipe name per log folder, whatever its case or spelling', () => {
    const a = path.join(os.tmpdir(), 'RAMS', 'logs');
    expect(pipeName(a)).toBe(pipeName(a.toUpperCase()));
    expect(pipeName(a)).toBe(pipeName(`${a}${path.sep}.`));
    expect(pipeName(a)).not.toBe(pipeName(path.join(os.tmpdir(), 'RAMS-test', 'logs')));
    expect(pipeName(a).startsWith(String.raw`\\.\pipe\rams-connector-`)).toBe(true);
    expect(pipeName(a)).toMatch(/-[0-9a-f]{16}$/);
  });

  test('off Windows there is nothing to hold', async () => {
    const lock = await holdInstanceLock('x', { platform: 'linux' });
    expect(lock).toEqual({ release: expect.any(Function) });
  });

  winOnly('a second holder for the same folder is refused until the first lets go; another folder is not', async () => {
    const dir = path.join(os.tmpdir(), `rams-lock-${process.pid}-${Date.now()}`);
    const first = await holdInstanceLock(dir);
    expect(first).not.toBeNull();
    expect(await holdInstanceLock(dir)).toBeNull();
    const other = await holdInstanceLock(`${dir}-other`);
    expect(other).not.toBeNull();
    await other.release();
    await first.release();
    const again = await holdInstanceLock(dir);
    expect(again).not.toBeNull();
    await again.release();
  });
});
