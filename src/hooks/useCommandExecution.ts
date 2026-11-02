import { useState, useEffect, useRef } from 'react';
import { executeCommand as executeApiCommand } from '../server/api';
import { useToast } from '../components/Toast/ToastContext';
import { AuthService } from '../server/auth';

interface CommandExecutionState {
  output: string;
  isLoading: boolean;
  error: string | null;
}

export const useCommandExecution = () => {
  const [state, setState] = useState<CommandExecutionState>({
    output: '',
    isLoading: false,
    error: null
  });
  const loadingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const { showToast } = useToast();

  // Safety cleanup for loading state
  useEffect(() => {
    return () => {
      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
      }
    };
  }, []);

  // commandOrPayload can be string (legacy) or object (new structured commands)
  const execute = async (commandOrPayload: string | object) => {
    if (state.isLoading || !window.userInitiatedCommand) {
      // Silently skip - no need to log
      return;
    }

    if (loadingTimeoutRef.current) {
      clearTimeout(loadingTimeoutRef.current);
      loadingTimeoutRef.current = null;
    }

    // commandForLog logic removed as it was unused


    setState(prev => ({
      ...prev,
      isLoading: true,
      error: null,
      output: 'Executing command, please wait...'
    }));

    loadingTimeoutRef.current = setTimeout(() => {
      setState(prev => {
        if (prev.isLoading) {
          return {
            ...prev,
            isLoading: false,
            output: prev.output === 'Executing command, please wait...'
              ? 'Command execution timed out. Results may be incomplete.'
              : prev.output
          };
        }
        return prev;
      });
    }, 30000);

    try {
      // Call the imported API function (renamed to executeApiCommand to avoid confusion with this 'execute' method)
      const result = await executeApiCommand(commandOrPayload);

      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
        loadingTimeoutRef.current = null;
      }

      setState(prev => ({
        ...prev,
        output: result, // result is expected to be the string output from the server
        isLoading: false,
        error: null // Clear previous errors on new success
      }));

      return result; // Return the result for immediate use
    } catch (error) {
      const typedError = error instanceof Error ? error : new Error(String(error));

      if (loadingTimeoutRef.current) {
        clearTimeout(loadingTimeoutRef.current);
        loadingTimeoutRef.current = null;
      }

      const errorMessage = typedError.message;
      if (errorMessage.includes('401') ||
        errorMessage.toLowerCase().includes('unauthorized') ||
        errorMessage.toLowerCase().includes('not authenticated') ||
        errorMessage.toLowerCase().includes('authentication required') ||
        errorMessage.includes('Command execution failed with status: 401')) {
        showToast({
          title: 'Session Expired',
          description: 'Please log in again.',
          type: 'error',
          duration: 10000
        });
        const authService = new AuthService();
        authService.logout();

        setTimeout(() => {
          window.location.href = '/';
        }, 3000);
        throw typedError; // Re-throw to stop execution flow
      } else {
        setState(prev => ({ ...prev, error: errorMessage, output: '', isLoading: false }));
        throw typedError; // Re-throw so caller knows it failed
      }
    }
  };

  const clearOutput = () => {
    setState(prev => ({ ...prev, output: '', error: null }));
  };

  return {
    ...state,
    execute,
    clearOutput
  };
};
