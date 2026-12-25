export type Role = 'CUSTOMER' | 'PROVIDER';
export type AvailabilityStatus = 'AVAILABLE' | 'UNAVAILABLE';
export type RequestStatus = 'PENDING' | 'ACCEPTED' | 'COMPLETED' | 'CANCELLED';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: AuthUser;
}

export interface ProviderProfile {
  id: string;
  email: string;
  fullName: string;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  updatedAt: string;
}

export interface RequestParty {
  id: string;
  fullName: string;
}

export interface RequestLocation {
  latitude: number;
  longitude: number;
  label: string | null;
}

export interface ServiceRequestPreview {
  id: string;
  reference: string;
  status: RequestStatus;
  pickup: RequestLocation;
  destination: RequestLocation;
  assignedProviderId: string | null;
  assignedProvider: RequestParty | null;
  acceptedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  pickupDistanceKm?: number;
}

/**
 * Full request details are only present for the owning customer and the
 * assigned provider. Unassigned providers receive a preview without
 * customerId/customer/notes until they accept the request.
 */
export interface ServiceRequest extends ServiceRequestPreview {
  customerId?: string;
  customer?: RequestParty;
  notes?: string | null;
}

export interface RequestsMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  scope: string;
}

export interface RequestsResponse {
  data: ServiceRequest[];
  meta: RequestsMeta;
}

export interface NearbyRequestsResponse {
  data: ServiceRequestPreview[];
  meta: {
    latitude: number;
    longitude: number;
    radiusKm: number;
    limit: number;
    count: number;
  };
}

export interface AvailableProvider {
  id: string;
  fullName: string;
  availability: AvailabilityStatus;
  currentLatitude: number | null;
  currentLongitude: number | null;
  distanceKm: number;
}

export interface AvailableProvidersResponse {
  data: AvailableProvider[];
  meta: {
    latitude: number;
    longitude: number;
    radiusKm: number;
    limit: number;
    count: number;
  };
}

export interface CreateRequestInput {
  pickupLatitude: number;
  pickupLongitude: number;
  pickupLabel?: string;
  destinationLatitude: number;
  destinationLongitude: number;
  destinationLabel?: string;
  notes?: string;
}

export type RequestScope = 'all' | 'assigned' | 'eligible';

export interface ListRequestsParams {
  status?: RequestStatus;
  scope?: RequestScope;
  page?: number;
  limit?: number;
}

export interface DiscoveryParams {
  lat: number;
  lng: number;
  radiusKm?: number;
  limit?: number;
}

export interface ApiErrorBody {
  success: false;
  statusCode: number;
  error: string;
  code: string;
  message: string;
  details?: unknown;
  path: string;
  method: string;
  requestId: string | null;
  timestamp: string;
}

export interface ValidationDetail {
  field?: string;
  message: string;
}
