import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { ErrorResponseDto } from '../common/dto/error-response.dto';
import { AuthenticatedUser } from '../common/interfaces/authenticated-user.interface';
import { ParseUuidPipe } from '../common/pipes/parse-uuid.pipe';
import { CreateServiceRequestDto } from './dto/create-service-request.dto';
import { DiscoverRequestsQueryDto } from './dto/discover-requests-query.dto';
import { ListRequestsQueryDto } from './dto/list-requests-query.dto';
import {
  NearbyRequestsResponseDto,
  ServiceRequestDto,
  ServiceRequestListResponseDto,
  ServiceRequestPreviewDto,
} from './dto/request-response.dto';
import { RequestPreviewView, ServiceRequestView } from './request.serializer';
import { NearbyRequests, PaginatedRequests, RequestsService } from './requests.service';

@ApiTags('Requests')
@ApiBearerAuth('bearer')
@ApiExtraModels(ServiceRequestDto, ServiceRequestPreviewDto)
@Controller('requests')
export class RequestsController {
  constructor(private readonly requestsService: RequestsService) {}

  @Post()
  @Roles(Role.CUSTOMER)
  @ApiOperation({
    summary: 'Create a service request (customer only)',
    description:
      'Creates a PENDING request owned by the authenticated customer. The assigned provider is initially empty.',
  })
  @ApiBody({ type: CreateServiceRequestDto })
  @ApiCreatedResponse({ type: ServiceRequestDto, description: 'Request created.' })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Validation error.' })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not a customer.' })
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateServiceRequestDto,
  ): Promise<ServiceRequestView> {
    return this.requestsService.create(user.id, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List authorized or eligible requests',
    description:
      'Customers receive only their own requests (full shape). Providers receive their assigned requests (full shape) plus unassigned PENDING requests ' +
      '(redacted previews without customerId, customer or notes); use scope=assigned or scope=eligible to narrow the provider view. Supports status filtering and pagination.',
  })
  @ApiOkResponse({ type: ServiceRequestListResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListRequestsQueryDto,
  ): Promise<PaginatedRequests> {
    return this.requestsService.list(user, query);
  }

  @Get('available')
  @Roles(Role.PROVIDER)
  @ApiOperation({
    summary: 'Discover nearby pending requests (provider only)',
    description:
      'Returns unassigned PENDING requests within radiusKm of (lat, lng), ordered by great-circle distance to pickup. ' +
      'Items are redacted previews without customerId, customer or notes until a provider is assigned. ' +
      'The list is read live from PostgreSQL so newly accepted/cancelled requests are never returned.',
  })
  @ApiOkResponse({ type: NearbyRequestsResponseDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not a provider.' })
  findAvailableNearby(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: DiscoverRequestsQueryDto,
  ): Promise<NearbyRequests> {
    return this.requestsService.findAvailableNearby(query, user);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get a single service request',
    description:
      'Accessible to the customer who owns the request and the assigned provider with full details (customer, notes), ' +
      'or to any provider while the request is PENDING and unassigned with a redacted preview (no customerId, customer or notes). Other users receive 403.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({
    description: 'Full request for the owner or assigned provider; redacted preview for eligible providers.',
    schema: {
      oneOf: [{ $ref: getSchemaPath(ServiceRequestDto) }, { $ref: getSchemaPath(ServiceRequestPreviewDto) }],
    },
  })
  @ApiBadRequestResponse({ type: ErrorResponseDto, description: 'Malformed UUID or invalid query.' })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Unrelated user.' })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  getById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUuidPipe) id: string,
  ): Promise<ServiceRequestView | RequestPreviewView> {
    return this.requestsService.getById(user, id);
  }

  @Post(':id/accept')
  @Roles(Role.PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept a pending request (provider only)',
    description:
      'Atomically assigns a PENDING request to an AVAILABLE provider. Exactly one concurrent caller succeeds. ' +
      'A provider with another ACCEPTED request receives 409 PROVIDER_HAS_ACTIVE_REQUEST. ' +
      'A repeated accept by the already-assigned provider is idempotent and returns the same request with 200.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ServiceRequestDto, description: 'Request accepted (or already accepted by this provider).' })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not a provider.' })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description:
      'REQUEST_ALREADY_ACCEPTED, PROVIDER_UNAVAILABLE, PROVIDER_HAS_ACTIVE_REQUEST, or INVALID_STATUS_TRANSITION.',
  })
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUuidPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.accept(id, user.id);
  }

  @Post(':id/complete')
  @Roles(Role.PROVIDER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Complete an accepted request (assigned provider only)',
    description:
      'Transitions ACCEPTED -> COMPLETED. Only the provider currently assigned to the request may complete it; ' +
      'any other status transition is rejected with 409.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ServiceRequestDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not the assigned provider.' })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'INVALID_STATUS_TRANSITION.' })
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUuidPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.complete(id, user.id);
  }

  @Post(':id/cancel')
  @Roles(Role.CUSTOMER)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a pending request (requesting customer only)',
    description:
      'Transitions PENDING -> CANCELLED. Only the customer who created the request may cancel it, and only while it is PENDING; ' +
      'accepted or completed requests cannot be cancelled.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: ServiceRequestDto })
  @ApiBadRequestResponse({ type: ErrorResponseDto })
  @ApiUnauthorizedResponse({ type: ErrorResponseDto })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'Caller is not the requesting customer.' })
  @ApiNotFoundResponse({ type: ErrorResponseDto })
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'INVALID_STATUS_TRANSITION.' })
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUuidPipe) id: string,
  ): Promise<ServiceRequestView> {
    return this.requestsService.cancel(id, user.id);
  }
}
