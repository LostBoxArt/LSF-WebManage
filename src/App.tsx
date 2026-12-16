import { useCallback, useEffect, useState } from 'react';
import { ToastProvider, useToast } from './components/Toast/ToastContext';
import ManageInterface from './components/operations/OperationsConsole';
import { coreFeatures, loadFeatures, type Features } from './lib/features';
import { logout } from './lib/api';
import { AuthService } from './lib/auth';
import LoginForm from './components/LoginForm';
import { appName, appSubtitle } from './config/branding';

const authService = new AuthService();

const AppContent = () => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [username, setUsername] = useState('');
  const [previousAuthState, setPreviousAuthState] = useState<boolean | null>(null);
  const { showToast } = useToast();

  const checkAuthentication = useCallback(async () => {
    const isAuth = await authService.isAuthenticated();

    if (previousAuthState === true && !isAuth) {
      showToast({
        title: 'Session Expired',
        description: 'You have been logged out due to inactivity. Please log in again.',
        type: 'warning',
        duration: 10000
      });
    }

    setIsAuthenticated(isAuth);
    setPreviousAuthState(isAuth);

    if (isAuth) {
      const storedUsername = authService.getCurrentUsername();
      if (storedUsername) {
        setUsername(storedUsername);
      }
    }
  }, [previousAuthState, showToast]);

  useEffect(() => {
    void checkAuthentication();
  }, [checkAuthentication]);

  useEffect(() => {
    const checkInterval = window.setInterval(() => {
      void checkAuthentication();
    }, 60000);

    return () => window.clearInterval(checkInterval);
  }, [checkAuthentication]);

  useEffect(() => {
    document.body.dataset.surface = isAuthenticated ? 'ops' : 'login';
    return () => {
      delete document.body.dataset.surface;
    };
  }, [isAuthenticated]);

  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    if (!isAuthenticated) {
      setFeatures(null);
      return;
    }
    const controller = new AbortController();
    void loadFeatures(controller.signal).then(setFeatures).catch(() => {
      if (controller.signal.aborted) return;
      setFeatures(coreFeatures);
      showToast({ title: 'Optional features unavailable', description: 'Reload to retry loading server settings.', type: 'warning' });
    });
    return () => controller.abort();
  }, [isAuthenticated, showToast]);

  const handleLogin = async (user: string, password: string) => {
    const success = await authService.login(user, password);
    if (!success) {
      throw new Error('Invalid credentials');
    }

    setIsAuthenticated(true);
    setUsername(user);
    setPreviousAuthState(true);
  };

  const handleLogout = () => {
    authService.logout();
    setIsAuthenticated(false);
    setUsername('');
    setPreviousAuthState(false);
    void logout();
    window.location.href = '/';
  };

  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-enterprise-900 text-slate-100 light:bg-enterprise-light-900 light:text-slate-900">
        {features ? (
          <ManageInterface features={features} username={username} onLogout={handleLogout} />
        ) : <div role="status" className="p-6">Loading console…</div>}
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-enterprise-900 text-slate-100 light:bg-transparent light:text-slate-900">
      <div className="relative z-10">
        <div className="relative overflow-hidden border-b border-enterprise-700/50 px-6 pb-12 pt-10 light:border-slate-300/90 lg:px-8">
          <div className="absolute inset-0 bg-gradient-to-b from-enterprise-800 to-transparent light:from-slate-100/40 light:via-transparent light:to-transparent" />
          <div className="relative mx-auto max-w-7xl">
            <div className="mx-auto max-w-4xl rounded-3xl border border-enterprise-700/40 bg-enterprise-800/25 p-8 text-center shadow-enterprise light:border-slate-300/90 light:bg-white/90 light:shadow-[0_20px_46px_-30px_rgba(15,23,42,0.42)]">
              <h1 className="text-4xl font-display font-bold md:text-6xl">
                <span className="inline-block bg-gradient-enterprise from-enterprise-400 to-enterprise-500 bg-clip-text pb-2 leading-normal text-transparent light:from-slate-700 light:to-slate-800">
                  {appName}
                </span>
              </h1>
              <p className="mx-auto max-w-2xl text-lg text-slate-400 light:text-slate-600 md:text-xl">
                {appSubtitle}
              </p>
              <div className="mx-auto mt-6 h-1.5 w-40 rounded-full bg-gradient-enterprise from-enterprise-500 to-enterprise-600 light:from-slate-400 light:to-slate-500" />
            </div>
          </div>
          <div className="absolute inset-0 grid-pattern opacity-10 light:opacity-25" />
        </div>

        <div className="flex items-center justify-center p-6">
          <div className="w-full max-w-md">
            <LoginForm onLogin={handleLogin} />
          </div>
        </div>
      </div>
    </div>
  );
};

function App() {
  return (
    <ToastProvider>
      <AppContent />
    </ToastProvider>
  );
}

export default App;
