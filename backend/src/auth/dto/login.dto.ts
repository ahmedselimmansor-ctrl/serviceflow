import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'customer@demo.test', description: 'Seeded demo account email.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(320)
  email: string;

  @ApiProperty({ example: 'Customer@123!', maxLength: 72 })
  @IsString()
  @MinLength(1, { message: 'password should not be empty' })
  @MaxLength(72, { message: 'password must not exceed 72 characters' })
  password: string;
}
