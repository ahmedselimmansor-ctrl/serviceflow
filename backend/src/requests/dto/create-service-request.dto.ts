import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

const trimToUndefined = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

export class CreateServiceRequestDto {
  @ApiProperty({ example: 30.06, minimum: -90, maximum: 90, description: 'Pickup latitude (WGS84).' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  pickupLatitude: number;

  @ApiProperty({ example: 31.22, minimum: -180, maximum: 180, description: 'Pickup longitude (WGS84).' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  pickupLongitude: number;

  @ApiPropertyOptional({ example: 'Zamalek, Cairo', maxLength: 160 })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(160)
  pickupLabel?: string;

  @ApiProperty({ example: 29.96, minimum: -90, maximum: 90, description: 'Destination latitude (WGS84).' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-90)
  @Max(90)
  destinationLatitude: number;

  @ApiProperty({ example: 31.26, minimum: -180, maximum: 180, description: 'Destination longitude (WGS84).' })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-180)
  @Max(180)
  destinationLongitude: number;

  @ApiPropertyOptional({ example: 'Maadi, Cairo', maxLength: 160 })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(160)
  destinationLabel?: string;

  @ApiPropertyOptional({
    example: 'Two sealed boxes. Please call on arrival at the pickup gate.',
    maxLength: 500,
  })
  @IsOptional()
  @Transform(trimToUndefined)
  @IsString()
  @MaxLength(500)
  notes?: string;
}
