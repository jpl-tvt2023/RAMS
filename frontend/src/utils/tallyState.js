// What TallyPrime on the office PC is doing, from the Connector's last
// heartbeat (connector.tally):
//   answering  TallyPrime replies
//   closed     nothing listens on its port: TallyPrime isn't open yet. The
//              Connector starts when Windows signs in, usually before anyone
//              opens Tally, so this is a wait, not a fault
//   error      anything else (it times out, drops the connection, or
//              something other than Tally answers)
// Connector 0.8.1 says `waiting`; 0.8.0 only sends the message, so its
// "Nothing is listening" is read the same way.
export function tallyState(tally) {
  if (!tally) return null;
  if (tally.reachable) return 'answering';
  if (tally.waiting || /nothing is listening/i.test(tally.message || '')) return 'closed';
  return 'error';
}

// The Connector's last error, unless it only says TallyPrime isn't open
// (what Connector 0.8.0 reported as an error).
export function realLastError(connector) {
  const e = connector?.last_error;
  if (!e) return null;
  return /^Tally: Nothing is listening/i.test(e) ? null : e;
}
