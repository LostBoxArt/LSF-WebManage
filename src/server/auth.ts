interface AuthToken {
  username: string;
  expiresAt: number;
}

export class AuthService {
  private static readonly TOKEN_KEY = 'auth_token';
  private static readonly TOKEN_EXPIRY = 24 * 60 * 60 * 1000; // 24 hours in milliseconds

  constructor() {
    // Initialize authentication state by checking for existing valid token
    this.checkStoredToken();
  }

  private checkStoredToken(): void {
    const token = this.getStoredToken();
    if (token && this.isTokenValid(token)) {
      // Token exists and is valid
      return;
    }
    // Invalid or expired token should be removed
    this.clearStoredToken();
  }

  private generateToken(username: string): AuthToken {
    return {
      username,
      expiresAt: Date.now() + AuthService.TOKEN_EXPIRY
    };
  }

  private storeToken(token: AuthToken): void {
    localStorage.setItem(AuthService.TOKEN_KEY, JSON.stringify(token));
    // Also store in sessionStorage as backup
    sessionStorage.setItem(AuthService.TOKEN_KEY, JSON.stringify(token));
  }

  private getStoredToken(): AuthToken | null {
    // Try localStorage first, then sessionStorage as backup
    const tokenStr = localStorage.getItem(AuthService.TOKEN_KEY) || 
                    sessionStorage.getItem(AuthService.TOKEN_KEY);
    if (!tokenStr) return null;
    try {
      return JSON.parse(tokenStr) as AuthToken;
    } catch {
      return null;
    }
  }

  private clearStoredToken(): void {
    localStorage.removeItem(AuthService.TOKEN_KEY);
    sessionStorage.removeItem(AuthService.TOKEN_KEY);
  }

  private isTokenValid(token: AuthToken): boolean {
    return token.expiresAt > Date.now();
  }

  async login(username: string, password: string): Promise<boolean> {
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include', // Important for session cookies
        body: JSON.stringify({ username, password }),
      });

      if (!response.ok) {
        throw new Error('Authentication failed');
      }

      const data = await response.json();
      if (data.success) {
        // Use the username from the server response if available
        const serverUsername = data.username || username;
        const token = this.generateToken(serverUsername);
        this.storeToken(token);
        return true;
      }
      return false;
    } catch (error) {
      console.error('Authentication error:', error);
      return false;
    }
  }

  logout(): void {
    this.clearStoredToken();
    // Also clear session
    fetch('/api/auth/logout', { 
      method: 'POST',
      credentials: 'include'
    }).catch(console.error);
  }

  async isAuthenticated(): Promise<boolean> {
    const token = this.getStoredToken();
    if (token === null || !this.isTokenValid(token)) {
      this.clearStoredToken(); // Ensure token is cleared if invalid locally
      return false;
    }

    try {
      const response = await fetch('/api/auth/check', {
        method: 'GET',
        credentials: 'include', // Important for session cookies
      });

      if (!response.ok) {
        // If the check endpoint itself fails (e.g., 500 error), treat as unauthenticated
        this.clearStoredToken();
        return false;
      }

      const data = await response.json();
      if (data.authenticated) {
        return true;
      }

      // If server says not authenticated, clear local token
      this.clearStoredToken();
      return false;
    } catch (error) {
      console.error('Error checking authentication status with server:', error);
      // Network failure is not a logout: keep the local session and let the
      // next API call decide. Clearing here logs operators out on a blip.
      const token = this.getStoredToken();
      return token !== null && this.isTokenValid(token);
    }
  }

  getCurrentUsername(): string | null {
    const token = this.getStoredToken();
    return token && this.isTokenValid(token) ? token.username : null;
  }
}
