// One Connector per install. The scheduled task also fires every 5 minutes to
// bring a stopped Connector back, and Task Scheduler only knows about the copy
// it started itself -- so a copy started by hand would otherwise get company.
//
// The lock is a Windows named pipe, named after the log folder (one per
// install): listening on a pipe name already in use fails, and Windows frees
// the name the moment the process holding it ends, however it ends, so a crash
// never leaves a stale lock behind. Elsewhere (tests, CI) there is no lock.
const net = require('net');
const path = require('path');
const crypto = require('crypto');

function pipeName(logDir) {
  const key = crypto.createHash('sha1').update(path.resolve(String(logDir || '')).toLowerCase()).digest('hex').slice(0, 16);
  return `\\\\.\\pipe\\rams-connector-${key}`;
}

// Resolves to { release() } when this process now holds the lock, or null
// when another Connector for the same install already does.
function holdInstanceLock(logDir, { platform = process.platform } = {}) {
  if (platform !== 'win32') return Promise.resolve({ release() {} });
  const name = pipeName(logDir);
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => socket.end('rams-connector\n'));
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' || e.code === 'EACCES') resolve(null);
      else reject(e);
    });
    server.listen(name, () => {
      server.unref(); // never what keeps the process alive
      resolve({ release: () => new Promise((done) => { server.close(() => done()); }) });
    });
  });
}

module.exports = { holdInstanceLock, pipeName };
