import { Injectable } from '@nestjs/common';
import {
  AvailabilityStatus,
  Prisma,
  RequestStatus,
  Role,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { AppException } from '../common/exceptions/app.exception';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { isUniqueConstraintViolation } from '../common/utils/prisma-errors';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { DiscoverRequestsQueryDto } from './dto/discover-requests-query.dto';
import { CreateServiceRequestDto } from './dto/create-service-request.dto';
import { ListRequestsQueryDto, RequestScope } from './dto/list-requests-query.dto';
import {
  REQUEST_INCLUDE,
  RequestPreviewView,
  RequestWithRelations,
  serializeRequest,
  serializeRequestPreview,
  ServiceRequestView,
} from './request.serializer';

export interface PaginatedRequests {
  data: Array<ServiceRequestView | RequestPreviewView>;
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    scope: string;
  };
}

export interface NearbyRequests {
  data: RequestPreviewView[];
  meta: {
    latitude: number;
    longitude: number;
    radiusKm: number;
    limit: number;
    count: number;
  };
}

interface ProviderLockRow {
  id: string;
  role: string;
  availability: string;
  is_active: boolean;
}

interface DistanceRow {
  id: string;
  distance_km: number;
}

@Injectable()
export class RequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------------------------------------------------------------------------
  // Create
  // ---------------------------------------------------------------------------

  async create(customerId: string, dto: CreateServiceRequestDto): Promise<ServiceRequestView> {
    if (
      dto.pickupLatitude === dto.destinationLatitude &&
      dto.pickupLongitude === dto.destinationLongitude
    ) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Request validation failed.', [
        {
          field: 'destinationLatitude',
          message: 'Destination must be different from the pickup location.',
        },
      ]);
    }

    const id = randomUUID();
    // Human-friendly, guaranteed-unique display reference derived from the UUID.
    const reference = `SR-${id.slice(0, 8).toUpperCase()}`;

    const request = await this.prisma.serviceRequest.create({
      data: {
        id,
        reference,
        customerId,
        pickupLatitude: dto.pickupLatitude,
        pickupLongitude: dto.pickupLongitude,
        pickupLabel: dto.pickupLabel ?? null,
        destinationLatitude: dto.destinationLatitude,
        destinationLongitude: dto.destinationLongitude,
        destinationLabel: dto.destinationLabel ?? null,
        notes: dto.notes ?? null,
        status: RequestStatus.PENDING,
      },
      include: REQUEST_INCLUDE,
    });

    const view = serializeRequest(request);
    // Unassigned providers in the provider room only receive the redacted preview.
    await this.notifications.notifyRequestCreated(serializeRequestPreview(request));
    return view;
  }

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  async list(user: AuthenticatedUser, query: ListRequestsQueryDto): Promise<PaginatedRequests> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const scope = query.scope ?? RequestScope.ALL;

    const filters: Prisma.ServiceRequestWhereInput[] = [];
    let effectiveScope: string;

    if (user.role === Role.CUSTOMER) {
      // Customers only ever see their own requests; scope is ignored for them.
      filters.push({ customerId: user.id });
      effectiveScope = 'own';
    } else if (scope === RequestScope.ASSIGNED) {
      filters.push({ assignedProviderId: user.id });
      effectiveScope = RequestScope.ASSIGNED;
    } else if (scope === RequestScope.ELIGIBLE) {
      filters.push({ status: RequestStatus.PENDING, assignedProviderId: null });
      effectiveScope = RequestScope.ELIGIBLE;
    } else {
      filters.push({
        OR: [
          { assignedProviderId: user.id },
          { status: RequestStatus.PENDING, assignedProviderId: null },
        ],
      });
      effectiveScope = RequestScope.ALL;
    }

    if (query.status) {
      filters.push({ status: query.status });
    }

    const where: Prisma.ServiceRequestWhereInput = { AND: filters };

    const [total, requests] = await this.prisma.$transaction([
      this.prisma.serviceRequest.count({ where }),
      this.prisma.serviceRequest.findMany({
        where,
        include: REQUEST_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      data: requests.map((request) => this.serializeForViewer(request, user)),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
        scope: effectiveScope,
      },
    };
  }

  async getById(
    user: AuthenticatedUser,
    requestId: string,
  ): Promise<ServiceRequestView | RequestPreviewView> {
    const request = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });

    if (!request) {
      throw AppException.notFound('REQUEST_NOT_FOUND', 'Service request not found.');
    }

    const isCustomerOwner = user.role === Role.CUSTOMER && request.customerId === user.id;
    const isAssignedProvider =
      user.role === Role.PROVIDER && request.assignedProviderId === user.id;
    const isEligiblePending =
      user.role === Role.PROVIDER &&
      request.status === RequestStatus.PENDING &&
      request.assignedProviderId === null;

    if (!isCustomerOwner && !isAssignedProvider && !isEligiblePending) {
      throw AppException.forbidden(
        'REQUEST_ACCESS_DENIED',
        'You do not have access to this service request.',
      );
    }

    // The owning customer and the assigned provider get the full payload;
    // an eligible provider merely browsing pending work gets the redacted preview.
    return isCustomerOwner || isAssignedProvider
      ? serializeRequest(request)
      : serializeRequestPreview(request);
  }

  /**
   * Geolocation-based provider discovery of pending requests near a point.
   * Pending requests are already visible to providers through GET /requests?scope=eligible;
   * this endpoint ranks them by great-circle distance from the provider.
   */
  async findAvailableNearby(query: DiscoverRequestsQueryDto, _provider: AuthenticatedUser): Promise<NearbyRequests> {
    const latitude = Number(query.lat.toFixed(5));
    const longitude = Number(query.lng.toFixed(5));
    const radiusKm = query.radiusKm ?? 30;
    const limit = query.limit ?? 20;

    const rows = await this.prisma.$queryRaw<DistanceRow[]>`
      SELECT id, distance_km
      FROM (
        SELECT
          id,
          created_at,
          ROUND(
            (
              6371 * 2 * ASIN(
                SQRT(
                  LEAST(
                    1.0,
                    POWER(SIN(RADIANS(pickup_latitude - ${latitude}) / 2), 2)
                    + COS(RADIANS(${latitude})) * COS(RADIANS(pickup_latitude))
                    * POWER(SIN(RADIANS(pickup_longitude - ${longitude}) / 2), 2)
                  )
                )
              )
            )::numeric,
            2
          )::float8 AS distance_km
        FROM service_requests
        WHERE status = 'PENDING'
          AND assigned_provider_id IS NULL
      ) ranked
      WHERE distance_km <= ${radiusKm}
      ORDER BY distance_km ASC, created_at DESC
      LIMIT ${limit}
    `;

    const ids = rows.map((row) => row.id);
    const requests = ids.length
      ? await this.prisma.serviceRequest.findMany({
          where: {
            id: { in: ids },
            // Re-check eligibility at read time in case a request was claimed between queries.
            status: RequestStatus.PENDING,
            assignedProviderId: null,
          },
          include: REQUEST_INCLUDE,
        })
      : [];

    const requestById = new Map(requests.map((request) => [request.id, request]));
    const data: RequestPreviewView[] = rows.flatMap((row) => {
      const request = requestById.get(row.id);
      if (!request) return [];
      return [serializeRequestPreview(request, { pickupDistanceKm: Number(row.distance_km) })];
    });

    return {
      data,
      meta: {
        latitude,
        longitude,
        radiusKm,
        limit,
        count: data.length,
      },
    };
  }

  /**
   * Full details (including customer identity and notes) are only returned to
   * the customer who owns the request or the provider assigned to it. Any other
   * visible request is an unassigned PENDING request and uses the redacted preview.
   */
  private serializeForViewer(
    request: RequestWithRelations,
    user: AuthenticatedUser,
  ): ServiceRequestView | RequestPreviewView {
    const isOwner = user.role === Role.CUSTOMER && request.customerId === user.id;
    const isAssigned = user.role === Role.PROVIDER && request.assignedProviderId === user.id;
    return isOwner || isAssigned ? serializeRequest(request) : serializeRequestPreview(request);
  }

  // ---------------------------------------------------------------------------
  // State transitions
  // ---------------------------------------------------------------------------

  /**
   * Accept a pending request.
   *
   * Concurrency design:
   *  1. The provider row is locked FOR SHARE inside the transaction, serialising
   *     accept against concurrent availability changes and guaranteeing the
   *     provider is AVAILABLE at the moment of assignment.
   *  2. A single conditional UPDATE ... WHERE status='PENDING' AND assigned_provider_id
   *     IS NULL claims the request. PostgreSQL row locking means only one
   *     concurrent transaction can match the row; others re-evaluate the
   *     predicate and update zero rows.
   *  3. The partial unique index `service_requests_one_active_per_provider_idx`
   *     rejects any second ACCEPTED request for the same provider, even under
   *     concurrent accepts of different requests.
   *  4. Re-accepting by the provider already assigned to the request returns
   *     the existing assignment (idempotent, no duplicate write/notification).
   */
  async accept(requestId: string, providerId: string): Promise<ServiceRequestView> {
    let result: { request: ServiceRequestView; changed: boolean };

    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const existing = await tx.serviceRequest.findUnique({
            where: { id: requestId },
            include: REQUEST_INCLUDE,
          });

          if (!existing) {
            throw AppException.notFound('REQUEST_NOT_FOUND', 'Service request not found.');
          }

          // Idempotent retry: same provider already owns this assignment.
          if (
            existing.status === RequestStatus.ACCEPTED &&
            existing.assignedProviderId === providerId
          ) {
            return { request: serializeRequest(existing), changed: false };
          }

          if (
            existing.status === RequestStatus.ACCEPTED &&
            existing.assignedProviderId !== providerId
          ) {
            throw AppException.conflict(
              'REQUEST_ALREADY_ACCEPTED',
              'This request has already been accepted by another provider.',
            );
          }

          if (existing.status !== RequestStatus.PENDING) {
            throw AppException.conflict(
              'INVALID_STATUS_TRANSITION',
              `Only pending requests can be accepted. This request is already ${existing.status.toLowerCase()}.`,
            );
          }

          // Lock the provider row so availability cannot flip while we claim a request.
          const providers = await tx.$queryRaw<ProviderLockRow[]>`
            SELECT id, role::text AS role, availability::text AS availability, is_active
            FROM users
            WHERE id = ${providerId}::uuid
            FOR SHARE
          `;
          const provider = providers[0];

          if (!provider || provider.role !== Role.PROVIDER || !provider.is_active) {
            throw AppException.forbidden('FORBIDDEN', 'Provider account is not active.');
          }

          if (provider.availability !== AvailabilityStatus.AVAILABLE) {
            throw AppException.conflict(
              'PROVIDER_UNAVAILABLE',
              'Set your availability to AVAILABLE before accepting requests.',
            );
          }

          // Single conditional UPDATE: the database arbitrates concurrent claims.
          const claimed = await tx.serviceRequest.updateMany({
            where: {
              id: requestId,
              status: RequestStatus.PENDING,
              assignedProviderId: null,
            },
            data: {
              status: RequestStatus.ACCEPTED,
              assignedProviderId: providerId,
              acceptedAt: new Date(),
              version: { increment: 1 },
            },
          });

          if (claimed.count === 1) {
            const accepted = await tx.serviceRequest.findUniqueOrThrow({
              where: { id: requestId },
              include: REQUEST_INCLUDE,
            });
            return { request: serializeRequest(accepted), changed: true };
          }

          // We lost the race. Re-read the committed/updated row and classify the outcome.
          const current = await tx.serviceRequest.findUnique({
            where: { id: requestId },
            include: REQUEST_INCLUDE,
          });

          if (!current) {
            throw AppException.notFound('REQUEST_NOT_FOUND', 'Service request not found.');
          }

          if (
            current.status === RequestStatus.ACCEPTED &&
            current.assignedProviderId === providerId
          ) {
            // Concurrent retry by the same provider: still one assignment, no duplicate effect.
            return { request: serializeRequest(current), changed: false };
          }

          if (current.status === RequestStatus.ACCEPTED) {
            throw AppException.conflict(
              'REQUEST_ALREADY_ACCEPTED',
              'This request has already been accepted by another provider.',
            );
          }

          if (current.status === RequestStatus.PENDING && current.assignedProviderId === null) {
            throw AppException.conflict(
              'REQUEST_NOT_AVAILABLE',
              'The request could not be accepted right now. Please retry.',
            );
          }

          throw AppException.conflict(
            'INVALID_STATUS_TRANSITION',
            `Only pending requests can be accepted. This request is already ${current.status.toLowerCase()}.`,
          );
        },
        { maxWait: 5_000, timeout: 10_000 },
      );
    } catch (error) {
      if (error instanceof AppException) throw error;

      // The partial unique index fired: this provider already has another ACCEPTED request.
      if (isUniqueConstraintViolation(error)) {
        throw AppException.conflict(
          'PROVIDER_HAS_ACTIVE_REQUEST',
          'You already have an active accepted request. Complete it before accepting another.',
        );
      }

      throw error;
    }

    if (result.changed) {
      await this.notifications.notifyRequestAccepted(result.request);
    }

    return result.request;
  }

  /**
   * Complete an ACCEPTED request. Only its assigned provider may do so.
   * The conditional UPDATE ensures PENDING/CANCELLED/COMPLETED rows can never
   * jump to COMPLETED and is safe against concurrent completion attempts.
   */
  async complete(requestId: string, providerId: string): Promise<ServiceRequestView> {
    const updated = await this.prisma.serviceRequest.updateMany({
      where: {
        id: requestId,
        status: RequestStatus.ACCEPTED,
        assignedProviderId: providerId,
      },
      data: {
        status: RequestStatus.COMPLETED,
        completedAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (updated.count === 1) {
      const completed = await this.prisma.serviceRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: REQUEST_INCLUDE,
      });
      const view = serializeRequest(completed);
      await this.notifications.notifyRequestCompleted(view);
      return view;
    }

    const existing = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });

    if (!existing) {
      throw AppException.notFound('REQUEST_NOT_FOUND', 'Service request not found.');
    }

    if (existing.assignedProviderId && existing.assignedProviderId !== providerId) {
      throw AppException.forbidden(
        'REQUEST_NOT_ASSIGNED_TO_YOU',
        'Only the provider assigned to this request can complete it.',
      );
    }

    throw AppException.conflict(
      'INVALID_STATUS_TRANSITION',
      `Only accepted requests can be completed. This request is ${existing.status.toLowerCase()}.`,
    );
  }

  /**
   * Cancel a PENDING request. Only the customer who created it may do so.
   * Racing cancel against accept is resolved by the row lock on the same
   * conditional UPDATE: exactly one side observes a matching row.
   */
  async cancel(requestId: string, customerId: string): Promise<ServiceRequestView> {
    const updated = await this.prisma.serviceRequest.updateMany({
      where: {
        id: requestId,
        customerId,
        status: RequestStatus.PENDING,
        assignedProviderId: null,
      },
      data: {
        status: RequestStatus.CANCELLED,
        cancelledAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (updated.count === 1) {
      const cancelled = await this.prisma.serviceRequest.findUniqueOrThrow({
        where: { id: requestId },
        include: REQUEST_INCLUDE,
      });
      const view = serializeRequest(cancelled);
      await this.notifications.notifyRequestCancelled(view);
      return view;
    }

    const existing = await this.prisma.serviceRequest.findUnique({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });

    if (!existing) {
      throw AppException.notFound('REQUEST_NOT_FOUND', 'Service request not found.');
    }

    if (existing.customerId !== customerId) {
      throw AppException.forbidden(
        'REQUEST_ACCESS_DENIED',
        'Only the customer who created this request can cancel it.',
      );
    }

    throw AppException.conflict(
      'INVALID_STATUS_TRANSITION',
      `Only pending requests can be cancelled. This request is ${existing.status.toLowerCase()}.`,
    );
  }
}
