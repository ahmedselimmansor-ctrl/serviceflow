import { AvailabilityStatus, Role, User } from '@prisma/client';

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderProfile {
  id: string;
  email: string;
  fullName: string;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  updatedAt: string;
}

/** Maps a User row to a safe response shape. Never includes passwordHash. */
export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    availability: user.availability,
    currentLatitude: user.currentLatitude,
    currentLongitude: user.currentLongitude,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function toProviderProfile(user: User): ProviderProfile {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    availability: user.availability,
    currentLatitude: user.currentLatitude,
    currentLongitude: user.currentLongitude,
    updatedAt: user.updatedAt.toISOString(),
  };
}
