import { ApiPropertyOptional } from '@nestjs/swagger';
import { RequestStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

export enum RequestScope {
  ALL = 'all',
  ASSIGNED = 'assigned',
  ELIGIBLE = 'eligible',
}

export class ListRequestsQueryDto {
  @ApiPropertyOptional({
    enum: RequestStatus,
    description: 'Filter by request status.',
  })
  @IsOptional()
  @IsEnum(RequestStatus)
  status?: RequestStatus;

  @ApiPropertyOptional({
    enum: RequestScope,
    default: RequestScope.ALL,
    description:
      'Provider-only view: all (own assigned + unassigned pending), assigned (own only), eligible (unassigned pending only). Ignored for customers, who always see only their own requests.',
  })
  @IsOptional()
  @IsEnum(RequestScope)
  scope: RequestScope = RequestScope.ALL;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ example: 20, default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;
}
