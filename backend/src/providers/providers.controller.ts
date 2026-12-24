import { Body, Controller, Get, Patch, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { ProviderProfile } from '../common/utils/user.mapper';
import { DiscoverProvidersQueryDto } from './dto/discover-providers-query.dto';
import {
  AvailableProvidersResponseDto,
  ProviderProfileDto,
} from './dto/provider-response.dto';
import { UpdateAvailabilityDto } from './dto/update-availability.dto';
import { AvailableProvidersResult, ProvidersService } from './providers.service';

@ApiTags('Providers')
@ApiBearerAuth('bearer')
@Controller('providers')
export class ProvidersController {
  constructor(private readonly providersService: ProvidersService) {}

  @Patch('me/availability')
  @Roles(Role.PROVIDER)
  @ApiOperation({
    summary: 'Update my availability (provider only)',
    description:
      'Sets the authenticated provider to AVAILABLE or UNAVAILABLE. Optionally records the ' +
      'provider current coordinates (both latitude and longitude together) for nearby discovery. ' +
      'Only AVAILABLE providers can accept requests; changing availability invalidates provider discovery caches.',
  })
  @ApiBody({ type: UpdateAvailabilityDto })
  @ApiOkResponse({ type: ProviderProfileDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not a provider.' })
  updateMyAvailability(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateAvailabilityDto,
  ): Promise<ProviderProfile> {
    return this.providersService.updateMyAvailability(user.id, dto);
  }

  @Get('available')
  @ApiOperation({
    summary: 'Discover available providers near a coordinate',
    description:
      'Returns AVAILABLE providers within radiusKm of (lat, lng), sorted by great-circle distance. ' +
      'Results are cached in Redis for a short TTL and invalidated whenever a provider changes availability or location.',
  })
  @ApiOkResponse({ type: AvailableProvidersResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  discoverAvailableProviders(@Query() query: DiscoverProvidersQueryDto): Promise<AvailableProvidersResult> {
    return this.providersService.discoverAvailableProviders(query);
  }
}
