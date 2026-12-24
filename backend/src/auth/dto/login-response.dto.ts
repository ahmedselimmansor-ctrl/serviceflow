import { ApiProperty } from '@nestjs/swagger';
import { AvailabilityStatus, Role } from '@prisma/client';

export class AuthUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'customer@demo.test' })
  email: string;

  @ApiProperty({ example: 'Mariam Hassan' })
  fullName: string;

  @ApiProperty({ enum: Role, example: Role.CUSTOMER })
  role: Role;

  @ApiProperty({ enum: AvailabilityStatus, example: AvailabilityStatus.UNAVAILABLE })
  availability: AvailabilityStatus;

  @ApiProperty({ example: null, nullable: true })
  currentLatitude: number | null;

  @ApiProperty({ example: null, nullable: true })
  currentLongitude: number | null;

  @ApiProperty({ example: '2026-12-23T12:00:00.000Z' })
  createdAt: string;

  @ApiProperty({ example: '2026-12-23T12:00:00.000Z' })
  updatedAt: string;
}

export class LoginResponseDto {
  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' })
  accessToken: string;

  @ApiProperty({ example: 'Bearer' })
  tokenType: string;

  @ApiProperty({ example: 3600, description: 'Token lifetime in seconds.' })
  expiresIn: number;

  @ApiProperty({ type: AuthUserDto })
  user: AuthUserDto;
}
