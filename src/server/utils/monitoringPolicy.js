// LSF may return a short name for a qualified query or vice versa.
// Two qualified hosts in different domains are never interchangeable.
export function sameLsfHost(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || !left || !right) return false;
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  return a === b || (!a.includes('.') && b.startsWith(a + '.')) ||
    (!b.includes('.') && a.startsWith(b + '.'));
}

// Check before changing LSF and again when installing the session. Another
// request or a monitoring tick can change the plan while the close is pending.
export function monitoringConflict(session, reboot, reopen) {
  if (session?.status === 'rebooting') {
    return 'Reboot or reopen already in progress. Check LSF and Tower before retrying.';
  }
  if (session?.status === 'active' &&
      (session.shouldReboot !== reboot || (reboot && session.shouldOpen !== reopen))) {
    return 'Different reboot or reopen settings are already active. Review the existing session before changing the plan.';
  }
  return null;
}
