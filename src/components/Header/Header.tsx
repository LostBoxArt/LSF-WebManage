import { useEffect, useState } from 'react';
import { Command, LogOut, Moon, RefreshCcw, Sun, User } from 'lucide-react';
import { appName } from '../../config/branding';

interface HeaderProps {
  onLogout: () => void;
  onOpenCommandMenu: () => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
  sectionTitle: string;
  shortcutLabel: string;
  username?: string;
}

const capitalizeFirstLetter = (value: string) => {
  if (!value) {
    return '';
  }

  return value.charAt(0).toUpperCase() + value.slice(1);
};

export const Header = ({
  onLogout,
  onOpenCommandMenu,
  onRefresh,
  isRefreshing = false,
  sectionTitle,
  shortcutLabel,
  username
}: HeaderProps) => {
  const [isDark, setIsDark] = useState(true);

  useEffect(() => {
    const storedTheme = localStorage.getItem('theme');
    const defaultDark = storedTheme === 'dark' || !storedTheme;

    document.documentElement.classList.toggle('dark', defaultDark);
    document.documentElement.classList.toggle('light', !defaultDark);
    setIsDark(defaultDark);
  }, []);

  const toggleDarkMode = () => {
    const nextDark = !isDark;
    document.documentElement.classList.toggle('dark', nextDark);
    document.documentElement.classList.toggle('light', !nextDark);
    localStorage.setItem('theme', nextDark ? 'dark' : 'light');
    setIsDark(nextDark);
  };

  return (
    <header className="ops-topbar">
      <div className="ops-topbar-section">
        <div>
          <div className="ops-topbar-eyebrow">{appName}</div>
          <h1 className="ops-topbar-title mt-1">{sectionTitle}</h1>
        </div>
      </div>

      <div className="ops-topbar-actions">
        <button type="button" className="ops-button-secondary" onClick={onRefresh} disabled={isRefreshing}>
          <RefreshCcw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          {isRefreshing ? 'Refreshing…' : 'Refresh'}
        </button>

        <button type="button" className="ops-button-secondary" onClick={onOpenCommandMenu}>
          <Command className="h-4 w-4" />
          Commands
          <span className="ops-kbd">{shortcutLabel}</span>
        </button>

        {username ? (
          <div className="ops-user-pill">
            <User className="h-4 w-4" />
            <span>{capitalizeFirstLetter(username)}</span>
          </div>
        ) : null}

        <button type="button" className="ops-icon-button" onClick={toggleDarkMode} aria-label="Toggle theme">
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button type="button" className="ops-button-secondary" onClick={onLogout}>
          <LogOut className="h-4 w-4" />
          Logout
        </button>
      </div>
    </header>
  );
};

declare global {
  interface Window {
    _checkHostIntervals?: NodeJS.Timeout[];
    _jobsIntervals?: NodeJS.Timeout[];
    _allIntervals?: NodeJS.Timeout[];
    globalAutoRefreshActive?: boolean;
    jobsAutoRefreshActive?: boolean;
    _lastCheckHostIntervalId?: NodeJS.Timeout | null;
    _lastJobsIntervalId?: NodeJS.Timeout | null;
    userExpectsAutoRefresh?: boolean;
    hasManuallyEnabledAutoRefresh?: boolean;
    userInitiatedCommand?: boolean;
    autoRefreshFlags?: {
      checkHost: boolean;
      jobs: boolean;
      gpu: boolean;
      hosts: boolean;
      queues: boolean;
      [key: string]: boolean;
    };
  }
}
