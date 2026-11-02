// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('branding', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses the generic LSF defaults', async () => {
    const { appName, appSubtitle } = await import('../../src/config/branding');

    expect(appName).toBe('LSF WebManage');
    expect(appSubtitle).toBe('HPC administration console');
  });

  it('reads overrides from VITE_* environment variables', async () => {
    vi.stubEnv('VITE_APP_NAME', 'Acme HPC');
    vi.stubEnv('VITE_APP_SUBTITLE', 'Acme console');

    const { appName, appSubtitle } = await import('../../src/config/branding');

    expect(appName).toBe('Acme HPC');
    expect(appSubtitle).toBe('Acme console');
  });
});
