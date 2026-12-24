import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { CustomerPage } from './pages/CustomerPage';
import { LoginPage } from './pages/LoginPage';
import { ProviderPage } from './pages/ProviderPage';
import { Logo } from './components/Logo';

function SplashScreen() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-ink text-white">
      <div className="relative">
        <div className="absolute inset-0 animate-ping rounded-2xl bg-brand-500/25" />
        <div className="relative">
          <Logo variant="light" />
        </div>
      </div>
      <p className="text-sm font-medium text-white/50">Loading your workspace…</p>
    </div>
  );
}

function AppRoutes() {
  const { initializing, user } = useAuth();

  if (initializing) return <SplashScreen />;
  if (!user) return <LoginPage />;
  return user.role === 'CUSTOMER' ? <CustomerPage /> : <ProviderPage />;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </ToastProvider>
  );
}
