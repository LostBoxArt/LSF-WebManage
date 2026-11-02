export interface ClosedHostData {
  hostname: string;
  status: string;
  runningJobs: string;
  reason: string;
}

const CLOSED_HOST_LINE =
  /^Host:\s*(?<hostname>[^,]+),\s*Status:\s*(?<status>[^,]+),\s*Running Jobs:\s*(?<runningJobs>\d+),\s*Reason:\s*(?<reason>.+)$/;

export const parseClosedHostsOutput = (output: string): ClosedHostData[] => {
  if (!output || output.includes('No closed hosts found')) {
    return [];
  }

  return output
    .split('\n')
    .map((line) => line.trim())
    .map((line) => line.match(CLOSED_HOST_LINE))
    .filter((match): match is RegExpMatchArray & { groups: NonNullable<RegExpMatchArray['groups']> } => Boolean(match?.groups))
    .map((match) => ({
      hostname: match.groups.hostname.trim(),
      status: match.groups.status.trim(),
      runningJobs: match.groups.runningJobs.trim(),
      reason: match.groups.reason.trim()
    }));
};
