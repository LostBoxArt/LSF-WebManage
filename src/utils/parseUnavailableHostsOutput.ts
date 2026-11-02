export interface UnavailableHostData {
  hostname: string;
  status: string;
}

export const parseUnavailableHostsOutput = (output: string): UnavailableHostData[] => {
  const lines = output.split('\n');
  const hosts: UnavailableHostData[] = [];
  const unavailableStatusPattern = /^(unavail|unreach)$/i;

  for (const line of lines) {
    const normalized = line.trim();
    if (!normalized) {
      continue;
    }

    if (/^no unavailable hosts found\.?$/i.test(normalized) || /^host(?:name)?\b/i.test(normalized)) {
      continue;
    }

    const parts = normalized.split(/\s+/);
    if (parts.length < 2) {
      continue;
    }

    const hostname = parts[0];
    const status = parts[1];

    if (!unavailableStatusPattern.test(status)) {
      continue;
    }

    hosts.push({
      hostname,
      status
    });
  }

  return hosts;
};
