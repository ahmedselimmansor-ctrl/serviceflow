import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AvailabilityStatus } from '@prisma/client';
import { IsEnum, IsNumber, IsOptional, Max, Min } from 'class-validator';

export class UpdateAvailabilityDto {
  @ApiProperty({
    enum: AvailabilityStatus,
    example: AvailabilityStatus.AVAILABLE,
    description: 'Only AVAILABLE providers may accept pending requests.',
  })
  @IsEnum(AvailabilityStatus)
  availability: AvailabilityStatus;

  @ApiPropertyOptional({
    example: 30.0444,
    minimum: -90,
    maximum: 90,
    description: 'Optional provider latitude. Must be supplied together with longitude.',
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({
    example: 31.2357,
    minimum: -180,
    maximum: 180,
    description: 'Optional provider longitude. Must be supplied together with latitude.',
  })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  longitude?: number;
}
