import React, { useState, useEffect } from 'react';
import { LogIn, User, Lock, Sun, Moon } from 'lucide-react';
import { appName } from '../config/branding';

interface LoginFormProps {
  onLogin: (username: string, password: string) => Promise<void>;
}

const LoginForm: React.FC<LoginFormProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Check for saved theme preference
    const savedTheme = localStorage.getItem('theme');
    const prefersDark = savedTheme === 'dark' || 
      (savedTheme === null && window.matchMedia('(prefers-color-scheme: dark)').matches);
    
    setIsDark(prefersDark);
    
    if (prefersDark) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }
  }, []);

  const toggleDarkMode = () => {
    const newDarkMode = !isDark;
    setIsDark(newDarkMode);
    
    if (newDarkMode) {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      await onLogin(username, password);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Authentication failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto space-y-8">
      {/* Theme Toggle */}
      <div className="flex justify-end">
        <button
          onClick={toggleDarkMode}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-enterprise-700/50 light:bg-slate-100 hover:bg-enterprise-600 light:hover:bg-slate-200 transition-colors duration-200 text-slate-200 light:text-slate-900"
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          {isDark ? (
            <>
              <Sun className="h-5 w-5 text-yellow-200" />
              <span className="text-sm">Light Mode</span>
            </>
          ) : (
            <>
              <Moon className="h-5 w-5 text-slate-700" />
              <span className="text-sm">Dark Mode</span>
            </>
          )}
        </button>
      </div>

      {/* Logo and Title */}
      <div className="text-center space-y-2">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-enterprise-500/15 border border-enterprise-500/30 mb-4 animate-fade-in">
          <LogIn className="w-8 h-8 text-enterprise-500" />
        </div>
        <h2 className="text-2xl font-display font-bold text-slate-100 light:text-slate-900 animate-slide-up">
          Welcome Back
        </h2>
        <p className="text-slate-400 light:text-slate-900 text-sm animate-slide-up delay-75">
          Sign in to access the management interface
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 animate-fade-in delay-150">
        <div className="space-y-4">
          {/* Username Field */}
          <div className="space-y-2">
            <label htmlFor="username" className="block text-sm font-medium text-slate-300 light:text-slate-800">
              Username
            </label>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <User className="h-5 w-5 text-enterprise-400 group-hover:text-enterprise-500 transition-colors duration-200" />
              </div>
              <input
                type="text"
                id="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="input pl-10"
                placeholder="Enter your username"
                required
                autoComplete="username"
                autoFocus
              />
            </div>
          </div>

          {/* Password Field */}
          <div className="space-y-2">
            <label htmlFor="password" className="block text-sm font-medium text-slate-300 light:text-slate-800">
              Password
            </label>
            <div className="relative group">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Lock className="h-5 w-5 text-enterprise-400 group-hover:text-enterprise-500 transition-colors duration-200" />
              </div>
              <input
                type="password"
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input pl-10"
                placeholder="Enter your password"
                required
                autoComplete="current-password"
              />
            </div>
          </div>
        </div>

        {/* Error Message */}
        {error && (
          <div className="bg-status-error/10 border border-status-error/20 text-status-error p-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* Submit Button */}
        <button
          type="submit"
          disabled={isLoading}
          className="btn w-full py-2.5 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <div className="flex items-center justify-center space-x-2">
            {isLoading ? (
              <>
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent"></div>
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <LogIn className="w-5 h-5" />
                <span>Sign In</span>
              </>
            )}
          </div>
        </button>
      </form>

      {/* Footer */}
      <div className="text-center animate-fade-in delay-300">
        <p className="text-sm text-slate-400 light:text-slate-900">
          Protected access to {appName}
        </p>
      </div>
    </div>
  );
};

export default LoginForm;
