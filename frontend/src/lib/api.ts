import type {
  ApiErrorBody,
  AuthUser,
  AvailableProvidersResponse,
  CreateRequestInput,
  DiscoveryParams,
  ListRequestsParams,
  LoginResponse,
  NearbyRequestsResponse,
  ProviderProfile,
  RequestsResponse,
  ServiceRequest,
  ValidationDetail,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');

let authToken: string | null = null;
let unauthorizedHandler: ((rejectedToken: string | null) => void) | null = null;

export function setApiToken(token: string | null): void {
  authToken = token;
}

export function setUnauthorizedHandler(handler: ((rejectedToken: string | null) => void) | null): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, status: number, code: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field-level validation messages keyed by property name, when present. */
  get fieldErrors(): Record<string, string> {
    const result: Record<string, string> = {};
    if (!Array.isArray(this.details)) return result;
    for (const detail of this.details as ValidationDetail[]) {
      if (detail && typeof detail.field === 'string' && typeof detail.message === 'string') {
        result[detail.field] ??= detail.message;
      }
    }
    return result;
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuth?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, skipAuth, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);

  if (body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const requestToken = skipAuth ? null : authToken;
  if (requestToken) {
    headers.set('Authorization', `Bearer ${requestToken}`);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Unable to reach the ServiceFlow API. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
    );
  }

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const errorBody = (payload ?? {}) as Partial<ApiErrorBody>;
    const error = new ApiError(
      typeof errorBody.message === 'string' ? errorBody.message : `Request failed (${response.status}).`,
      response.status,
      typeof errorBody.code === 'string' ? errorBody.code : 'REQUEST_ERROR',
      errorBody.details,
    );

    if (response.status === 401 && !skipAuth) {
      unauthorizedHandler?.(requestToken);
    }
    throw error;
  }

  return payload as T;
}

function toQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

export const api = {
  login(email: string, password: string): Promise<LoginResponse> {
    return request<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuth: true,
    });
  },

  me(): Promise<AuthUser> {
    return request<AuthUser>('/auth/me');
  },

  updateAvailability(input: {
    availability: 'AVAILABLE' | 'UNAVAILABLE';
    latitude?: number;
    longitude?: number;
  }): Promise<ProviderProfile> {
    return request<ProviderProfile>('/providers/me/availability', {
      method: 'PATCH',
      body: input,
    });
  },

  discoverProviders(params: DiscoveryParams): Promise<AvailableProvidersResponse> {
    return request<AvailableProvidersResponse>(`/providers/available${toQuery({ ...params })}`);
  },

  listRequests(params: ListRequestsParams = {}): Promise<RequestsResponse> {
    return request<RequestsResponse>(`/requests${toQuery({ ...params })}`);
  },

  discoverRequests(params: DiscoveryParams): Promise<NearbyRequestsResponse> {
    return request<NearbyRequestsResponse>(`/requests/available${toQuery({ ...params })}`);
  },

  getRequest(id: string): Promise<ServiceRequest> {
    return request<ServiceRequest>(`/requests/${id}`);
  },

  createRequest(input: CreateRequestInput): Promise<ServiceRequest> {
    return request<ServiceRequest>('/requests', { method: 'POST', body: input });
  },

  acceptRequest(id: string): Promise<ServiceRequest> {
    return request<ServiceRequest>(`/requests/${id}/accept`, { method: 'POST', body: {} });
  },

  completeRequest(id: string): Promise<ServiceRequest> {
    return request<ServiceRequest>(`/requests/${id}/complete`, { method: 'POST', body: {} });
  },

  cancelRequest(id: string): Promise<ServiceRequest> {
    return request<ServiceRequest>(`/requests/${id}/cancel`, { method: 'POST', body: {} });
  },
};
