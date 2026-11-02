import { useEffect, useRef, useState, useCallback } from 'react';

interface UseAutoRefreshProps {
  enabled: boolean;
  interval?: number;
  onRefresh: () => Promise<void>;
  isExecuting?: boolean;
  hasInitialCheck?: boolean;
}

export const useAutoRefresh = ({
  enabled,
  interval = 90000, // default to 90 seconds per documentation
  onRefresh,
  isExecuting = false,
  hasInitialCheck = false
}: UseAutoRefreshProps) => {
  const [isActive, setIsActive] = useState(false);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);
  const isMounted = useRef(true);
  const isRefreshing = useRef(false);
  const effectiveInterval = Math.max(interval, 30000);

  // Clear interval helper
  const clearRefreshInterval = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    setIsActive(false);
  }, []);

  // Setup refresh function
  const setupRefresh = useCallback(() => {
    if (!enabled || !hasInitialCheck || isExecuting || !isMounted.current) {
      clearRefreshInterval();
      return;
    }

    // Only set up new interval if one doesn't exist
    if (!timeoutRef.current) {
      setIsActive(true);

      const scheduleNextRefresh = () => {
        timeoutRef.current = setTimeout(async () => {
          if (!isMounted.current || !enabled || isExecuting || isRefreshing.current) {
            clearRefreshInterval();
            return;
          }

          isRefreshing.current = true;
          try {
            await onRefresh();
            isRefreshing.current = false;
            if (isMounted.current && enabled && !isExecuting) {
              scheduleNextRefresh();
            }
          } catch {
            isRefreshing.current = false;
            if (isMounted.current) {
              clearRefreshInterval();
            }
          }
        }, effectiveInterval);
      };

      scheduleNextRefresh();
    }
  }, [enabled, effectiveInterval, onRefresh, isExecuting, hasInitialCheck, clearRefreshInterval]);

  // Effect for handling mount/unmount and dependency changes
  useEffect(() => {
    isMounted.current = true;
    
    // Setup refresh if conditions are met
    setupRefresh();

    // Cleanup function
    return () => {
      isMounted.current = false;
      clearRefreshInterval();
    };
  }, [enabled, effectiveInterval, onRefresh, isExecuting, hasInitialCheck, setupRefresh, clearRefreshInterval]);

  return {
    isActive,
    clearInterval: clearRefreshInterval
  };
};
