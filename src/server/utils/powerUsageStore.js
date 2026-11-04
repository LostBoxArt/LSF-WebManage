import fs from 'fs/promises';
import path from 'path';

const REPORT_FILENAME_REGEX = /^all_vendor_power_cpu_report_(\d{8}_\d{6})\.csv$/;
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const buildHostReportRegex = (host) => new RegExp(`^all_vendor_power_cpu_report_host_${escapeRegExp(host)}_(\\d{8}_\\d{6})\\.csv$`);

const BMC_SUFFIX = process.env.BMC_HOST_SUFFIX ?? '-ilo';

export const normalizePowerUsageHostname = (host) => {
  const base = String(host || '').trim().toLowerCase().split('.')[0];
  return BMC_SUFFIX && base.endsWith(BMC_SUFFIX) ? base.slice(0, -BMC_SUFFIX.length) : base;
};

const parseCsvLine = (line) => {
  return line
    .split(',')
    .map((value) => value.trim().replace(/^"|"$/g, ''));
};

const findLatestReportFile = async (dirPath, host) => {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }

  const candidates = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((name) => {
      if (host) {
        return buildHostReportRegex(host).test(name);
      }
      return REPORT_FILENAME_REGEX.test(name);
    });

  if (host && candidates.length === 0) {
    const fallbackCandidates = entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => REPORT_FILENAME_REGEX.test(name));

    if (fallbackCandidates.length > 0) {
      fallbackCandidates.sort();
      return path.join(dirPath, fallbackCandidates[fallbackCandidates.length - 1]);
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort();
  return path.join(dirPath, candidates[candidates.length - 1]);
};

export const getLatestPowerUsage = async ({ reportDir, host }) => {
  if (!reportDir) {
    throw new Error('Power report directory is not configured');
  }

  const sourceFile = await findLatestReportFile(reportDir, host || null);
  if (!sourceFile) {
    return {
      sourceFile: null,
      generatedAt: null,
      hosts: []
    };
  }

  const content = await fs.readFile(sourceFile, 'utf8');
  const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length <= 1) {
    return {
      sourceFile,
      generatedAt: null,
      hosts: []
    };
  }

  const headers = parseCsvLine(lines[0]).map((header) => header.trim().toLowerCase());
  const hostIdx = headers.indexOf('host');
  const powerIdx = headers.indexOf('power_w');
  if (hostIdx < 0 || powerIdx < 0) {
    const headerError = new Error('Power report has invalid header. Expected host,power_w');
    headerError.code = 'POWER_REPORT_INVALID_HEADER';
    throw headerError;
  }

  const byHost = new Map();
  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    if (cols.length <= Math.max(hostIdx, powerIdx)) {
      continue;
    }

    const shortHost = normalizePowerUsageHostname(cols[hostIdx]);
    if (!shortHost) {
      continue;
    }

    const rawPower = cols[powerIdx];
    if (rawPower === '') {
      byHost.set(shortHost, null);
      continue;
    }

    const powerW = Number(rawPower);
    if (!Number.isFinite(powerW)) {
      byHost.set(shortHost, null);
      continue;
    }

    byHost.set(shortHost, powerW);
  }

  const hosts = Array.from(byHost.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([hostname, power_w]) => ({ hostname, power_w }));

  return {
    sourceFile,
    generatedAt: path.basename(sourceFile).match(buildHostReportRegex(host || '') )?.[1]
      || path.basename(sourceFile).match(REPORT_FILENAME_REGEX)?.[1]
      || null,
    hosts
  };
};
