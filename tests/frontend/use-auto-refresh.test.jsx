// @vitest-environment jsdom

import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAutoRefresh } from '../../src/hooks/useAutoRefresh.ts';

describe('useAutoRefresh', () => {
  it('starts interval refreshes only after initial check', async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useAutoRefresh({
        enabled: true,
        interval: 30000,
        onRefresh,
        isExecuting: false,
        hasInitialCheck: true
      })
    );

    expect(result.current.isActive).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60000);
    });

    expect(onRefresh).toHaveBeenCalledTimes(2);
  });

  it('does not activate without manual initial check', () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    const { result } = renderHook(() =>
      useAutoRefresh({
        enabled: true,
        interval: 30000,
        onRefresh,
        hasInitialCheck: false
      })
    );

    expect(result.current.isActive).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('stops refreshing when disabled', async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    const { result, rerender } = renderHook(
      ({ enabled }) =>
        useAutoRefresh({
          enabled,
          interval: 30000,
          onRefresh,
          hasInitialCheck: true
        }),
      {
        initialProps: { enabled: true }
      }
    );

    expect(result.current.isActive).toBe(true);

    rerender({ enabled: false });
    expect(result.current.isActive).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('clears interval after refresh failure', async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn().mockRejectedValue(new Error('network error'));

    const { result } = renderHook(() =>
      useAutoRefresh({
        enabled: true,
        interval: 30000,
        onRefresh,
        hasInitialCheck: true
      })
    );

    expect(result.current.isActive).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30000);
    });

    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(result.current.isActive).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(90000);
    });

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('enforces a 30-second minimum interval', async () => {
    vi.useFakeTimers();
    const onRefresh = vi.fn().mockResolvedValue(undefined);

    renderHook(() =>
      useAutoRefresh({
        enabled: true,
        interval: 1000,
        onRefresh,
        hasInitialCheck: true
      })
    );

    await act(async () => {
      await vi.advanceTimersByTimeAsync(29000);
    });

    expect(onRefresh).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
