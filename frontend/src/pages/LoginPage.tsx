import { useMutation } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Briefcase,
  Eye,
  EyeOff,
  Info,
  LockKeyhole,
  Mail,
  MapPin,
  ShieldCheck,
  Sparkles,
  UserRound,
  Zap,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { Field, Input } from '../components/Form';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ApiError } from '../lib/api';
import { API_DOCS_URL, DEMO_ACCOUNTS } from '../lib/constants';
import { firstName } from '../lib/format';
import type { AuthUser } from '../types';

interface FormErrors {
  email?: string;
  password?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const HIGHLIGHTS = [
  {
    icon: Zap,
    title: 'Real-time dispatch',
    description: 'Providers are notified over WebSockets the instant a request is created.',
  },
  {
    icon: ShieldCheck,
    title: 'One winner, guaranteed',
    description: 'Simultaneous accepts are serialized in PostgreSQL — never a double assignment.',
  },
  {
    icon: MapPin,
    title: 'Nearby discovery',
    description: 'Geolocation search finds available providers around the pickup point.',
  },
];

function loginErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_CREDENTIALS') {
      return 'Email or password is incorrect. Try one of the demo accounts below.';
    }
    if (error.status === 429) {
      return 'Too many sign-in attempts. Wait a minute before trying again.';
    }
    return error.message;
  }
  return error instanceof Error ? error.message : 'Sign in failed. Please try again.';
}

export function LoginPage() {
  const { login } = useAuth();
  const { pushToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation<AuthUser, Error, { email: string; password: string }>({
    mutationFn: (credentials) => login(credentials.email, credentials.password),
    onSuccess: (user) => {
      pushToast({
        type: 'success',
        title: `Welcome back, ${firstName(user.fullName)}`,
        message:
          user.role === 'CUSTOMER'
            ? 'Your customer workspace is ready.'
            : 'Your provider workspace is ready.',
      });
    },
    onError: (error) => {
      setFormError(loginErrorMessage(error));
    },
  });

  const clearError = () => {
    if (formError) setFormError(null);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const errors: FormErrors = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      errors.email = 'Email is required.';
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setFormError(null);
    mutation.mutate({ email: trimmedEmail, password });
  };

  const signInWithDemo = (demoEmail: string, demoPassword: string) => {
    if (mutation.isPending) return;
    setEmail(demoEmail);
    setPassword(demoPassword);
    setFieldErrors({});
    setFormError(null);
    mutation.mutate({ email: demoEmail, password: demoPassword });
  };

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[minmax(0,47%)_minmax(0,1fr)]">
      {/* Brand panel */}
      <aside className="relative hidden h-screen flex-col justify-between overflow-y-auto bg-ink px-10 py-10 text-white lg:flex xl:px-14 xl:py-12">
        <div
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage: 'radial-gradient(rgba(255,255,255,0.09) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
          }}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-500/25 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-teal-500/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative">
          <Logo variant="light" />
        </div>

        <div className="relative my-10 max-w-xl">
          <p className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.2em] text-brand-300">
            <span className="h-px w-6 bg-brand-400/60" />
            Service requests, in motion
          </p>
          <h1 className="mt-4 text-[38px] font-extrabold leading-[1.06] tracking-[-0.04em] xl:text-[46px]">
            From request to provider,
            <br />
            <span className="text-brand-400">in one smooth flow.</span>
          </h1>
          <p className="mt-4 max-w-md text-[14px] leading-6 text-white/55">
            Customers create a pickup request, nearby available providers get notified instantly, and
            exactly one of them takes ownership.
          </p>

          {/* Mock live request */}
          <div className="mt-7 max-w-md rounded-2xl border border-white/10 bg-white/[0.06] p-4 shadow-2xl backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-[11px] font-bold tracking-wide text-white/70">
                SR-7C41A2D9
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-2.5 py-1 text-[10px] font-bold text-amber-300 ring-1 ring-inset ring-amber-300/20">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-amber-300" />
                </span>
                PENDING
              </span>
            </div>
            <div className="mt-3.5 flex gap-3">
              <div className="flex w-3 flex-col items-center pt-1.5" aria-hidden="true">
                <span className="h-2.5 w-2.5 rounded-full bg-brand-400 ring-4 ring-brand-400/15" />
                <span className="my-0.5 w-px flex-1 border-l-2 border-dashed border-white/20" />
                <span className="h-2.5 w-2.5 rotate-45 rounded-[3px] bg-white/80" />
              </div>
              <div className="min-w-0 flex-1 space-y-3">
                <div>
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/35">
                    Pickup
                  </p>
                  <p className="text-[13px] font-bold text-white">Zamalek, Cairo</p>
                </div>
                <div>
                  <p className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/35">
                    Drop-off
                  </p>
                  <p className="text-[13px] font-bold text-white">Maadi, Cairo</p>
                </div>
              </div>
            </div>
            <div className="mt-3.5 flex items-center gap-2 border-t border-white/10 pt-3 text-[11px] font-medium text-white/45">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Provider feed notified in real time
            </div>
          </div>

          {/* Feature highlights */}
          <ul className="mt-7 space-y-3.5">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.title} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-brand-300 ring-1 ring-inset ring-white/10">
                    <Icon className="h-4 w-4" strokeWidth={2.1} />
                  </span>
                  <div>
                    <p className="text-[13px] font-bold text-white">{item.title}</p>
                    <p className="mt-0.5 text-[12px] leading-5 text-white/45">{item.description}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="relative flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/35">
          <span>Built with NestJS · PostgreSQL · Redis · Socket.IO</span>
          <span className="font-mono">v1.0</span>
        </div>
      </aside>

      {/* Form panel */}
      <main className="flex min-h-screen flex-col px-5 py-7 sm:px-8 lg:px-12">
        <div className="mb-8 flex items-center justify-between lg:hidden">
          <Logo />
          <a
            href={API_DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-ink/60 transition hover:bg-ink/5 hover:text-ink"
          >
            <BookOpen className="h-4 w-4" strokeWidth={2} />
            API docs
          </a>
        </div>

        <div className="mx-auto flex w-full max-w-[440px] flex-1 flex-col justify-center">
          <div className="animate-fade-up">
            <p className="eyebrow mb-2">Welcome back</p>
            <h2 className="text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-ink">
              Sign in to ServiceFlow
            </h2>
            <p className="mt-2 text-[13.5px] leading-6 text-ink/50">
              Use a seeded demo account for one-click access, or enter your own credentials below.
            </p>
          </div>

          {/* Demo accounts */}
          <section className="mt-6 animate-fade-up" aria-labelledby="demo-accounts-heading">
            <div className="mb-2.5 flex items-center justify-between">
              <h3
                id="demo-accounts-heading"
                className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45"
              >
                <Sparkles className="h-3.5 w-3.5 text-brand-500" strokeWidth={2.2} />
                Demo accounts
              </h3>
              <span className="text-[11px] font-medium text-ink/35">One-click sign in</span>
            </div>

            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((account) => {
                const isCustomer = account.role === 'CUSTOMER';
                const isPendingAccount =
                  mutation.isPending && mutation.variables?.email === account.email;
                return (
                  <button
                    key={account.email}
                    type="button"
                    onClick={() => signInWithDemo(account.email, account.password)}
                    disabled={mutation.isPending}
                    className={clsx(
                      'group flex w-full items-center gap-3 rounded-2xl border border-ink/[0.08] bg-white px-3.5 py-3 text-left shadow-sm transition duration-150 hover:border-brand-300 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-60',
                      isPendingAccount && 'border-brand-300 ring-2 ring-brand-500/15',
                    )}
                  >
                    <Avatar
                      name={account.name}
                      tone={isCustomer ? 'brand' : 'teal'}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-[13.5px] font-bold tracking-[-0.01em] text-ink">
                          {account.name}
                        </p>
                        <span
                          className={clsx(
                            'inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider',
                            isCustomer
                              ? 'bg-brand-50 text-brand-700'
                              : 'bg-teal-500/10 text-teal-600',
                          )}
                        >
                          {isCustomer ? (
                            <UserRound className="h-2.5 w-2.5" strokeWidth={2.5} />
                          ) : (
                            <Briefcase className="h-2.5 w-2.5" strokeWidth={2.5} />
                          )}
                          {account.label}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-ink/45">{account.hint}</p>
                    </div>
                    {isPendingAccount ? (
                      <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-brand-500/25 border-t-brand-500" />
                    ) : (
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-ink/25 transition group-hover:translate-x-0.5 group-hover:text-brand-600"
                        strokeWidth={2.3}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <div className="my-5 flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-ink/[0.08]" />
            <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/30">
              or sign in manually
            </span>
            <span className="h-px flex-1 bg-ink/[0.08]" />
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-200/80 bg-rose-50 px-3.5 py-3 text-[12.5px] font-medium leading-5 text-rose-800 animate-fade-in"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" strokeWidth={2.2} />
                <span>{formError}</span>
              </div>
            ) : null}

            <Field label="Email address" htmlFor="login-email" error={fieldErrors.email}>
              <div className="relative">
                <Mail
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/30"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <Input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  placeholder="customer@demo.test"
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearError();
                    if (fieldErrors.email) {
                      setFieldErrors((previous) => ({ ...previous, email: undefined }));
                    }
                  }}
                  className="pl-10"
                  invalid={Boolean(fieldErrors.email)}
                  disabled={mutation.isPending}
                />
              </div>
            </Field>

            <Field label="Password" htmlFor="login-password" error={fieldErrors.password}>
              <div className="relative">
                <LockKeyhole
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/30"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    clearError();
                    if (fieldErrors.password) {
                      setFieldErrors((previous) => ({ ...previous, password: undefined }));
                    }
                  }}
                  className="pl-10 pr-11"
                  invalid={Boolean(fieldErrors.password)}
                  disabled={mutation.isPending}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink/35 transition hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" strokeWidth={2} />
                  ) : (
                    <Eye className="h-4 w-4" strokeWidth={2} />
                  )}
                </button>
              </div>
            </Field>

            <Button
              type="submit"
              size="lg"
              loading={mutation.isPending}
              className="mt-1 w-full"
            >
              {mutation.isPending ? (
                'Signing in…'
              ) : (
                <>
                  Sign in
                  <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
                </>
              )}
            </Button>
          </form>

          <p className="mt-4 flex items-start gap-2 text-[11.5px] leading-5 text-ink/40">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2} />
            There is no public registration or password recovery — accounts are provisioned and
            seeded for this demo. Demo credentials are shown for convenience and are local-only.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-ink/[0.07] pt-4 text-[11px] text-ink/35">
            <span>ServiceFlow · Backend Developer Technical Assessment</span>
            <a
              href={API_DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-bold text-ink/50 transition hover:text-brand-600"
            >
              <BookOpen className="h-3.5 w-3.5" strokeWidth={2.1} />
              API reference
            </a>
          </div>
        </div>
      </main>
    </div>
  );
}
