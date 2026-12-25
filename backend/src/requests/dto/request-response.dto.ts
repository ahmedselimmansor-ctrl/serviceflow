import { ApiExtraModels, ApiProperty, ApiPropertyOptional, getSchemaPath } from '@nestjs/swagger';
import { RequestStatus } from '@prisma/client';

export class RequestPartyDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Mariam Hassan' })
  fullName: string;
}

export class RequestLocationDto {
  @ApiProperty({ example: 30.06 })
  latitude: number;

  @ApiProperty({ example: 31.22 })
  longitude: number;

  @ApiProperty({ example: 'Zamalek, Cairo', nullable: true })
  label: string | null;
}

/**
 * Request shape returned to unassigned providers while a request is PENDING.
 * Customer identity (customerId/customer) and notes are intentionally omitted.
 */
export class ServiceRequestPreviewDto {
  @ApiProperty({ format: 'uuid', description: 'Unique request ID.' })
  id: string;

  @ApiProperty({ example: 'SR-7F4A9D51', description: 'Human-friendly unique reference.' })
  reference: string;

  @ApiProperty({ enum: RequestStatus, example: RequestStatus.PENDING })
  status: RequestStatus;

  @ApiProperty({ type: RequestLocationDto })
  pickup: RequestLocationDto;

  @ApiProperty({ type: RequestLocationDto })
  destination: RequestLocationDto;

  @ApiProperty({ format: 'uuid', nullable: true, example: null })
  assignedProviderId: string | null;

  @ApiProperty({ type: RequestPartyDto, nullable: true })
  assignedProvider: RequestPartyDto | null;

  @ApiProperty({ example: null, nullable: true, format: 'date-time' })
  acceptedAt: string | null;

  @ApiProperty({ example: null, nullable: true, format: 'date-time' })
  completedAt: string | null;

  @ApiProperty({ example: null, nullable: true, format: 'date-time' })
  cancelledAt: string | null;

  @ApiProperty({ example: 0, description: 'Optimistic concurrency/version counter, incremented on each transition.' })
  version: number;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;

  @ApiPropertyOptional({
    example: 4.82,
    description: 'Distance from the provider search origin to pickup, only present in nearby-request discovery.',
  })
  pickupDistanceKm?: number;
}

/**
 * Full request shape for the customer who owns the request and the provider
 * assigned to it. Includes customer identity and notes.
 */
export class ServiceRequestDto extends ServiceRequestPreviewDto {
  @ApiProperty({ format: 'uuid' })
  customerId: string;

  @ApiProperty({ type: RequestPartyDto })
  customer: RequestPartyDto;

  @ApiProperty({ example: 'Two sealed boxes.', nullable: true })
  notes: string | null;
}

export class RequestListMetaDto {
  @ApiProperty({ example: 1 })
  page: number;

  @ApiProperty({ example: 20 })
  limit: number;

  @ApiProperty({ example: 42 })
  total: number;

  @ApiProperty({ example: 3 })
  totalPages: number;

  @ApiProperty({
    example: 'all',
    description: 'Effective visibility scope: own (customer), all, assigned or eligible (provider).',
  })
  scope: string;
}

@ApiExtraModels(ServiceRequestDto, ServiceRequestPreviewDto)
export class ServiceRequestListResponseDto {
  @ApiProperty({
    oneOf: [{ $ref: getSchemaPath(ServiceRequestDto) }, { $ref: getSchemaPath(ServiceRequestPreviewDto) }],
    description:
      'Customers and assigned providers receive full ServiceRequestDto items. Pending unassigned requests visible to providers are returned as redacted ServiceRequestPreviewDto items without customerId, customer or notes.',
  })
  data: Array<ServiceRequestDto | ServiceRequestPreviewDto>;

  @ApiProperty({ type: RequestListMetaDto })
  meta: RequestListMetaDto;
}

export class NearbyRequestsMetaDto {
  @ApiProperty({ example: 30.0444 })
  latitude: number;

  @ApiProperty({ example: 31.2357 })
  longitude: number;

  @ApiProperty({ example: 30 })
  radiusKm: number;

  @ApiProperty({ example: 20 })
  limit: number;

  @ApiProperty({ example: 2 })
  count: number;
}

export class NearbyRequestsResponseDto {
  @ApiProperty({
    type: [ServiceRequestPreviewDto],
    description: 'Redacted previews: customer identity and notes are withheld until assignment.',
  })
  data: ServiceRequestPreviewDto[];

  @ApiProperty({ type: NearbyRequestsMetaDto })
  meta: NearbyRequestsMetaDto;
}
