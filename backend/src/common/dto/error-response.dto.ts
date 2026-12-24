import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ErrorResponseDto {
  @ApiProperty({ example: false })
  success: boolean;

  @ApiProperty({ example: 409 })
  statusCode: number;

  @ApiProperty({ example: 'Conflict' })
  error: string;

  @ApiProperty({
    example: 'REQUEST_ALREADY_ACCEPTED',
    description: 'Stable machine-readable error code.',
  })
  code: string;

  @ApiProperty({ example: 'This request has already been accepted by another provider.' })
  message: string;

  @ApiPropertyOptional({
    description: 'Field-level details, typically present for VALIDATION_ERROR.',
    example: [{ field: 'pickupLatitude', message: 'pickupLatitude must not be greater than 90' }],
  })
  details?: unknown;

  @ApiProperty({ example: '/requests/7f4a9d51-2c1c-4c4d-8e7f-3a25f9e8b101/accept' })
  path: string;

  @ApiProperty({ example: 'POST' })
  method: string;

  @ApiProperty({ example: '0f8a1c2e-5b6d-4a7e-9c1f-2d3e4f5a6b7c', nullable: true })
  requestId: string | null;

  @ApiProperty({ example: '2026-12-23T12:00:00.000Z' })
  timestamp: string;
}
