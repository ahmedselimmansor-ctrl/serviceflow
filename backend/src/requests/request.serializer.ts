import { Prisma, RequestStatus } from '@prisma/client';

export const REQUEST_INCLUDE = {
  customer: { select: { id: true, fullName: true } },
  assignedProvider: { select: { id: true, fullName: true } },
} as const satisfies Prisma.ServiceRequestInclude;

export type RequestWithRelations = Prisma.ServiceRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

export interface ServiceRequestView {
  id: string;
  reference: string;
  status: RequestStatus;
  customerId: string;
  customer: { id: string; fullName: string };
  pickup: { latitude: number; longitude: number; label: string | null };
  destination: { latitude: number; longitude: number; label: string | null };
  notes: string | null;
  assignedProviderId: string | null;
  assignedProvider: { id: string; fullName: string } | null;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  pickupDistanceKm?: number;
}

/**
 * Converts a database row into the public API shape. Only safe fields are
 * exposed: customer/provider emails and password hashes are never included.
 */
export function serializeRequest(
  request: RequestWithRelations,
  extras?: { pickupDistanceKm?: number },
): ServiceRequestView {
  return {
    id: request.id,
    reference: request.reference,
    status: request.status,
    customerId: request.customerId,
    customer: {
      id: request.customer.id,
      fullName: request.customer.fullName,
    },
    pickup: {
      latitude: request.pickupLatitude,
      longitude: request.pickupLongitude,
      label: request.pickupLabel,
    },
    destination: {
      latitude: request.destinationLatitude,
      longitude: request.destinationLongitude,
      label: request.destinationLabel,
    },
    notes: request.notes,
    assignedProviderId: request.assignedProviderId,
    assignedProvider: request.assignedProvider
      ? { id: request.assignedProvider.id, fullName: request.assignedProvider.fullName }
      : null,
    acceptedAt: request.acceptedAt ? request.acceptedAt.toISOString() : null,
    completedAt: request.completedAt ? request.completedAt.toISOString() : null,
    cancelledAt: request.cancelledAt ? request.cancelledAt.toISOString() : null,
    version: request.version,
    createdAt: request.createdAt.toISOString(),
    updatedAt: request.updatedAt.toISOString(),
    ...(extras?.pickupDistanceKm !== undefined ? { pickupDistanceKm: extras.pickupDistanceKm } : {}),
  };
}
