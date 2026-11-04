import { AuthService } from './auth';

const authService = new AuthService();

export const executeCommand = async (commandOrPayload: string | object) => {
  try {
    let requestBody;
    if (typeof commandOrPayload === 'string') {
      requestBody = JSON.stringify({ command: commandOrPayload });
    } else if (typeof commandOrPayload === 'object') {
      requestBody = JSON.stringify(commandOrPayload); // Send the object as is
    } else {
      // This case should ideally not be reached if called correctly from the hook
      console.error('Invalid payload type for API executeCommand:', commandOrPayload);
      throw new Error('Invalid argument to executeCommand: must be string or object.');
    }

    const response = await fetch('/api/execute', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include',
      body: requestBody
    });

    if (!response.ok) {
      let errorData = { error: `HTTP error! Status: ${response.status}` };
      try {
        errorData = await response.json();
      } catch {
        // If response is not JSON, use the HTTP status error
        console.warn('API error response was not valid JSON.');
      }
      
      if (response.status === 401) {
        console.warn('Authentication error (401) detected by API client.');
        // It's generally better for the UI to handle redirection or re-login prompts
        // authService.logout(); 
      }
      
      throw new Error(errorData.error || `Command execution failed with status: ${response.status}`);
    }

    const data = await response.json();
    // Ensure data.output exists, default to empty string if not
    return data.output !== undefined ? data.output : ''; 
  } catch (error) {
    // Log the error with more context if possible
    console.error('Error in API client executeCommand:', error instanceof Error ? error.message : String(error));
    // Re-throw the original error or a new one with more context
    throw error instanceof Error ? error : new Error(String(error));
  }
};

export async function login(username: string, password: string): Promise<boolean> {
  return authService.login(username, password);
}

export async function logout(): Promise<void> {
  authService.logout();
}

// Function to check if user is authenticated
export async function isAuthenticated(): Promise<boolean> {
  return authService.isAuthenticated();
}
