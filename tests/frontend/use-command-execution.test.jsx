// @vitest-environment jsdom

import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  executeApiCommandMock,
  showToastMock,
  logoutMock
} = vi.hoisted(() => ({
  executeApiCommandMock: vi.fn(),
  showToastMock: vi.fn(),
  logoutMock: vi.fn()
}));

vi.mock('../../src/server/api.ts', () => ({
  executeCommand: executeApiCommandMock
}));

vi.mock('../../src/components/Toast/ToastContext.tsx', () => ({
  useToast: () => ({
    showToast: showToastMock
  })
}));

vi.mock('../../src/server/auth.ts', () => ({
  // The hook constructs AuthService, so the mock must be a real constructor.
  AuthService: class {
    logout = logoutMock;
  }
}));

import { useCommandExecution } from '../../src/hooks/useCommandExecution.ts';

describe('useCommandExecution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.userInitiatedCommand = false;
  });

  it('does not execute when command is not user-initiated', async () => {
    const { result } = renderHook(() => useCommandExecution());

    const output = await result.current.execute('check_closed_hosts');

    expect(output).toBeUndefined();
    expect(executeApiCommandMock).not.toHaveBeenCalled();
  });

  it('executes command and stores successful output', async () => {
    executeApiCommandMock.mockResolvedValue('command output');
    window.userInitiatedCommand = true;

    const { result } = renderHook(() => useCommandExecution());

    await act(async () => {
      const output = await result.current.execute('check_host node001');
      expect(output).toBe('command output');
    });

    await waitFor(() => {
      expect(result.current.output).toBe('command output');
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error).toBeNull();
    });
  });

  it('handles unauthorized errors with toast + logout', async () => {
    executeApiCommandMock.mockRejectedValue(new Error('Command execution failed with status: 401'));
    window.userInitiatedCommand = true;
    vi.useFakeTimers();

    const { result } = renderHook(() => useCommandExecution());

    await act(async () => {
      await expect(result.current.execute('check_host node001')).rejects.toThrow('status: 401');
    });

    expect(showToastMock).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Session Expired',
      type: 'error'
    }));
    expect(logoutMock).toHaveBeenCalledOnce();
  });

  it('stores non-auth errors in hook state', async () => {
    executeApiCommandMock.mockRejectedValue(new Error('Command failed badly'));
    window.userInitiatedCommand = true;

    const { result } = renderHook(() => useCommandExecution());

    await act(async () => {
      await expect(result.current.execute('check_host node001')).rejects.toThrow('Command failed badly');
    });

    await waitFor(() => {
      expect(result.current.error).toBe('Command failed badly');
      expect(result.current.output).toBe('');
      expect(result.current.isLoading).toBe(false);
    });
  });
});
