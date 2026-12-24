import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { PublicUser } from '../common/utils/user.mapper';
import { AuthService, LoginResult } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { AuthUserDto, LoginResponseDto } from './dto/login-response.dto';

function positiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  // Resolved lazily per request so values loaded from a local .env by
  // ConfigModule (and validated at startup) are honoured.
  @Throttle({
    default: {
      limit: () => positiveInt(process.env.AUTH_THROTTLE_LIMIT, 20),
      ttl: () => positiveInt(process.env.THROTTLE_TTL_MS, 60_000),
    },
  })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authenticate a seeded test user',
    description:
      'Returns a signed JWT access token. Demo accounts are created by the seed script (see README).',
  })
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({ type: LoginResponseDto, description: 'Authenticated successfully.' })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Malformed body or invalid fields.' })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto, description: 'Invalid email or password.' })
  @ApiTooManyRequestsResponse({ type: ErrorResponseDto, description: 'Login rate limit exceeded.' })
  login(@Body() dto: LoginDto): Promise<LoginResult> {
    return this.authService.login(dto);
  }

  @Get('me')
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Get the currently authenticated user' })
  @ApiOkResponse({ type: AuthUserDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  me(@CurrentUser() user: AuthenticatedUser): Promise<PublicUser> {
    return this.authService.getMe(user.id);
  }
}
