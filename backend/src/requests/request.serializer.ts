import { Prisma, RequestStatus } from '@prisma/client';

export const REQUEST_INCLUDE = {
  customer: { select: { id: true, fullName: true } },
  assignedProvider: { select: { id: true, fullName: true } },
} as const satisfies Prisma.ServiceRequestInclude;

export type RequestWithRelations = Prisma.ServiceRequestGetPayload<{
  include: typeof REQUEST_INCLUDE;
}>;

/**
 * Payload for an unassigned provider while a request is still PENDING.
 *
 * It contains only the information needed to decide whether to accept the job
 * (route, distance, reference, timestamps). Customer identity (customerId and
 * customer name) and free-text notes are withheld until the provider is
 * assigned to the request.
 */
export interface RequestPreviewView {
  id: string;
  reference: string;
  status: RequestStatus;
  pickup: { latitude: number; longitude: number; label: string | null };
  destination: { latitude: number; longitude: number; label: string | null };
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

/** Full request view for the owning customer and the assigned provider. */
export interface ServiceRequestView extends RequestPreviewView {
  customerId: string;
  customer: { id: string; fullName: string };
  notes: string | null;
}

function serializePreview(
  request: RequestWithRelations,
  extras?: { pickupDistanceKm?: number },
): RequestPreviewView {
  return {
    id: request.id,
    reference: request.reference,
    status: request.status,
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

/**
 * Converts a database row into the full API shape for the customer who owns
 * the request or the provider assigned to it. Only safe fields are exposed:
 * emails and password hashes are never included.
 */
export function serializeRequest(
  request: RequestWithRelations,
  extras?: { pickupDistanceKm?: number },
): ServiceRequestView {
  return {
    ...serializePreview(request, extras),
    customerId: request.customerId,
    customer: {
      id: request.customer.id,
      fullName: request.customer.fullName,
    },
    notes: request.notes,
  };
}

/**
 * Converts a database row into the redacted preview shown to unassigned
 * providers for pending work (REST discovery and `request.created` events).
 */
export function serializeRequestPreview(
  request: RequestWithRelations,
  extras?: { pickupDistanceKm?: number },
): RequestPreviewView {
  return serializePreview(request, extras);
}
