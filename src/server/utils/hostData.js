const CLOSED_HOST_LINE =
  /^Host:\s*(?<hostname>[^,]+),\s*Status:\s*(?<status>[^,]+),\s*Running Jobs:\s*(?<runningJobs>\d+),\s*Reason:\s*(?<reason>.+)$/;

export const parseClosedHostsOutput = (output) => {
  if (!output || output.includes('No closed hosts found')) {
    return [];
  }

  return output
    .split('\n')
    .map((line) => line.trim())
    .map((line) => line.match(CLOSED_HOST_LINE))
    .filter(Boolean)
    .map(({ groups }) => ({
      hostname: groups.hostname.trim(),
      status: groups.status.trim(),
      running_jobs: Number.parseInt(groups.runningJobs, 10) || 0,
      reason: groups.reason.trim()
    }));
};
