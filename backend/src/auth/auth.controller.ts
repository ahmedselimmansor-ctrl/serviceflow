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

// Read at module load. Production/Compose supply these before Node starts; tests
// set them in test/setup-env.ts to avoid throttling their own login calls.
const LOGIN_THROTTLE_LIMIT = Number(process.env.AUTH_THROTTLE_LIMIT ?? 20) || 20;
const THROTTLE_TTL_MS = Number(process.env.THROTTLE_TTL_MS ?? 60_000) || 60_000;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle({ default: { limit: LOGIN_THROTTLE_LIMIT, ttl: THROTTLE_TTL_MS } })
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
