import type { RequestStatus } from '../types';

export const API_DOCS_URL = import.meta.env.VITE_API_DOCS_URL || '/docs';

export const STATUS_META: Record<
  RequestStatus,
  { label: string; description: string; badgeClass: string; dotClass: string }
> = {
  PENDING: {
    label: 'Pending',
    description: 'Waiting for an available provider to accept.',
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-600/20',
    dotClass: 'bg-amber-500',
  },
  ACCEPTED: {
    label: 'Accepted',
    description: 'A provider has accepted and is handling this request.',
    badgeClass: 'bg-sky-50 text-sky-800 ring-sky-600/20',
    dotClass: 'bg-sky-500',
  },
  COMPLETED: {
    label: 'Completed',
    description: 'The assigned provider completed this request.',
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
    dotClass: 'bg-emerald-500',
  },
  CANCELLED: {
    label: 'Cancelled',
    description: 'Cancelled by the customer before acceptance.',
    badgeClass: 'bg-stone-100 text-stone-600 ring-stone-500/20',
    dotClass: 'bg-stone-400',
  },
};

export const DEMO_ACCOUNTS = [
  {
    role: 'CUSTOMER' as const,
    label: 'Customer',
    name: 'Mariam Hassan',
    email: 'customer@demo.test',
    password: 'Customer@123!',
    hint: 'Create, track and cancel requests',
  },
  {
    role: 'PROVIDER' as const,
    label: 'Provider',
    name: 'Omar Khaled',
    email: 'provider1@demo.test',
    password: 'Provider@123!',
    hint: 'Available · Downtown Cairo',
  },
  {
    role: 'PROVIDER' as const,
    label: 'Provider',
    name: 'Sara Nabil',
    email: 'provider2@demo.test',
    password: 'Provider@123!',
    hint: 'Available · Dokki, Giza',
  },
];
