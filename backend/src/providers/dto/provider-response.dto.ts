import { ApiProperty } from '@nestjs/swagger';
import { AvailabilityStatus } from '@prisma/client';

export class ProviderProfileDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'provider1@demo.test' })
  email: string;

  @ApiProperty({ example: 'Omar Khaled' })
  fullName: string;

  @ApiProperty({ enum: AvailabilityStatus, example: AvailabilityStatus.AVAILABLE })
  availability: AvailabilityStatus;

  @ApiProperty({ example: 30.0444, nullable: true })
  currentLatitude: number | null;

  @ApiProperty({ example: 31.2357, nullable: true })
  currentLongitude: number | null;

  @ApiProperty({ example: '2026-12-23T12:00:00.000Z' })
  updatedAt: string;
}

export class AvailableProviderDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Omar Khaled' })
  fullName: string;

  @ApiProperty({ enum: AvailabilityStatus, example: AvailabilityStatus.AVAILABLE })
  availability: AvailabilityStatus;

  @ApiProperty({ example: 30.0444, nullable: true })
  currentLatitude: number | null;

  @ApiProperty({ example: 31.2357, nullable: true })
  currentLongitude: number | null;

  @ApiProperty({ example: 2.31, description: 'Great-circle distance from the search origin in kilometres.' })
  distanceKm: number;
}

export class AvailableProvidersMetaDto {
  @ApiProperty({ example: 30.06 })
  latitude: number;

  @ApiProperty({ example: 31.22 })
  longitude: number;

  @ApiProperty({ example: 20 })
  radiusKm: number;

  @ApiProperty({ example: 10 })
  limit: number;

  @ApiProperty({ example: 2 })
  count: number;
}

export class AvailableProvidersResponseDto {
  @ApiProperty({ type: [AvailableProviderDto] })
  data: AvailableProviderDto[];

  @ApiProperty({ type: AvailableProvidersMetaDto })
  meta: AvailableProvidersMetaDto;
}
