import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AvailabilityStatus, Prisma, Role } from '@prisma/client';
import { AppException } from '../common/exceptions/app.exception';
import { ProviderProfile, toProviderProfile } from '../common/utils/user.mapper';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService, SERVICE_KEY_PREFIX } from '../redis/redis.service';
import { DiscoverProvidersQueryDto } from './dto/discover-providers-query.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';

const PROVIDERS_CACHE_VERSION_KEY = `${SERVICE_KEY_PREFIX}cache:providers:version`;

export interface AvailableProvider {
  id: string;
  fullName: string;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  distanceKm: number;
}

export interface AvailableProvidersResult {
  data: AvailableProvider[];
  meta: {
    latitude: number;
    longitude: number;
    radiusKm: number;
    limit: number;
    count: number;
  };
}

interface ProviderDistanceRow {
  id: string;
  distance_km: number;
}

@Injectable()
export class ProvidersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async updateMyAvailability(providerId: string, dto: UpdateAvailabilityDto): Promise<ProviderProfile> {
    const hasLatitude = dto.latitude !== undefined && dto.latitude !== null;
    const hasLongitude = dto.longitude !== undefined && dto.longitude !== null;

    if (hasLatitude !== hasLongitude) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Request validation failed.', [
        {
          field: 'latitude',
          message: 'latitude and longitude must be provided together.',
        },
      ]);
    }

    if (hasLatitude && !Number.isFinite(dto.latitude)) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'latitude', message: 'latitude must be a finite number.' },
      ]);
    }
    if (hasLongitude && !Number.isFinite(dto.longitude)) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Request validation failed.', [
        { field: 'longitude', message: 'longitude must be a finite number.' },
      ]);
    }

    const data: Prisma.UserUpdateInput = { availability: dto.availability };
    if (hasLatitude && hasLongitude) {
      data.currentLatitude = dto.latitude;
      data.currentLongitude = dto.longitude;
    }

    const provider = await this.prisma.user.update({
      where: { id: providerId },
      data,
    });

    // Bump the cache version so every cached discovery result is invalidated at once.
    await this.redis.increment(PROVIDERS_CACHE_VERSION_KEY);

    return toProviderProfile(provider);
  }

  /**
   * Geolocation-based discovery of available providers around a point.
   * Results are cached for CACHE_TTL_SECONDS using a versioned key; coordinate
   * inputs are normalised to 5 decimals (~1 m) before querying and keying.
   * Cache invalidation is O(1) via a version counter bumped on availability changes.
   */
  async discoverAvailableProviders(query: DiscoverProvidersQueryDto): Promise<AvailableProvidersResult> {
    const latitude = Number(query.lat.toFixed(5));
    const longitude = Number(query.lng.toFixed(5));
    const radiusKm = query.radiusKm ?? 20;
    const limit = query.limit ?? 10;

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw AppException.badRequest('VALIDATION_ERROR', 'Coordinates must be finite numbers.');
    }

    const version = (await this.redis.getNumber(PROVIDERS_CACHE_VERSION_KEY)) ?? 0;
    const cacheKey = `${SERVICE_KEY_PREFIX}cache:providers:v${version}:${latitude}:${longitude}:${radiusKm}:${limit}`;
    const ttlSeconds = this.config.get<number>('CACHE_TTL_SECONDS', 30);

    const cached = await this.redis.getJson<AvailableProvidersResult>(cacheKey);
    if (cached) return cached;

    const rows = await this.prisma.$queryRaw<ProviderDistanceRow[]>`
      SELECT id, distance_km
      FROM (
        SELECT
          id,
          full_name,
          ROUND(
            (
              6371 * 2 * ASIN(
                SQRT(
                  LEAST(
                    1.0,
                    POWER(SIN(RADIANS(current_latitude - ${latitude}) / 2), 2)
                    + COS(RADIANS(${latitude})) * COS(RADIANS(current_latitude))
                    * POWER(SIN(RADIANS(current_longitude - ${longitude}) / 2), 2)
                  )
                )
              )
            )::numeric,
            2
          )::float8 AS distance_km
        FROM users
        WHERE role = 'PROVIDER'
          AND availability = 'AVAILABLE'
          AND is_active = true
          AND current_latitude IS NOT NULL
          AND current_longitude IS NOT NULL
      ) ranked
      WHERE distance_km <= ${radiusKm}
      ORDER BY distance_km ASC, full_name ASC
      LIMIT ${limit}
    `;

    const ids = rows.map((row) => row.id);
    const providers = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids }, role: Role.PROVIDER, isActive: true },
          select: {
            id: true,
            fullName: true,
            availability: true,
            currentLatitude: true,
            currentLongitude: true,
          },
        })
      : [];

    const providerById = new Map(providers.map((provider) => [provider.id, provider]));
    const data: AvailableProvider[] = rows.flatMap((row) => {
      const provider = providerById.get(row.id);
      if (!provider) return [];
      return [
        {
          id: provider.id,
          fullName: provider.fullName,
          availability: provider.availability,
          currentLatitude: provider.currentLatitude,
          currentLongitude: provider.currentLongitude,
          distanceKm: Number(row.distance_km),
        },
      ];
    });

    const result: AvailableProvidersResult = {
      data,
      meta: {
        latitude,
        longitude,
        radiusKm,
        limit,
        count: data.length,
      },
    };

    await this.redis.setJson(cacheKey, result, ttlSeconds);
    return result;
  }
}
