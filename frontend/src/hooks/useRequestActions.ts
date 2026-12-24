import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../context/ToastContext';
import { api, ApiError } from '../lib/api';
import { markSelfAction } from '../lib/selfActions';
import type { ServiceRequest } from '../types';

export interface RequestActionTarget {
  id: string;
  reference?: string;
}

/** Maps API error codes from lifecycle endpoints to human-friendly guidance. */
export function describeRequestError(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'REQUEST_ALREADY_ACCEPTED':
        return 'Another provider accepted this request first. The feed has been refreshed.';
      case 'PROVIDER_HAS_ACTIVE_REQUEST':
        return 'You already have one active request. Complete it before accepting another.';
      case 'PROVIDER_UNAVAILABLE':
        return 'Set your availability to Available before accepting new requests.';
      case 'INVALID_STATUS_TRANSITION':
        return 'This request changed state in the meantime. We refreshed its latest details.';
      case 'REQUEST_NOT_ASSIGNED_TO_YOU':
        return 'This request is no longer assigned to you.';
      case 'REQUEST_ACCESS_DENIED':
        return 'You do not have access to this request.';
      case 'REQUEST_NOT_FOUND':
        return 'This request no longer exists.';
      case 'VALIDATION_ERROR':
        return error.message;
      default:
        return error.message || 'Something went wrong. Please try again.';
    }
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}

function useInvalidateRequests() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['requests'] });
}

/** Provider accepts a pending request. Losing races are reported politely. */
export function useAcceptRequest() {
  const invalidate = useInvalidateRequests();
  const { pushToast } = useToast();

  return useMutation<ServiceRequest, Error, RequestActionTarget>({
    mutationFn: ({ id }) => {
      markSelfAction('assigned', id);
      return api.acceptRequest(id);
    },
    onSuccess: (request) => {
      pushToast({
        type: 'success',
        title: 'Request accepted',
        message: `${request.reference} is now assigned to you. Complete it when the job is done.`,
      });
    },
    onError: (error) => {
      pushToast({
        type: 'warning',
        title: 'Could not accept request',
        message: describeRequestError(error),
      });
    },
    onSettled: () => invalidate(),
  });
}

/** Assigned provider completes an accepted request. */
export function useCompleteRequest() {
  const invalidate = useInvalidateRequests();
  const { pushToast } = useToast();

  return useMutation<ServiceRequest, Error, RequestActionTarget>({
    mutationFn: ({ id }) => {
      markSelfAction('completed', id);
      return api.completeRequest(id);
    },
    onSuccess: (request) => {
      pushToast({
        type: 'success',
        title: 'Request completed',
        message: `${request.reference} has been marked as completed. The customer was notified.`,
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Could not complete request',
        message: describeRequestError(error),
      });
    },
    onSettled: () => invalidate(),
  });
}

/** Owning customer cancels a pending request. */
export function useCancelRequest() {
  const invalidate = useInvalidateRequests();
  const { pushToast } = useToast();

  return useMutation<ServiceRequest, Error, RequestActionTarget>({
    mutationFn: ({ id }) => {
      markSelfAction('cancelled', id);
      return api.cancelRequest(id);
    },
    onSuccess: (request) => {
      pushToast({
        type: 'info',
        title: 'Request cancelled',
        message: `${request.reference} was cancelled before a provider accepted it.`,
      });
    },
    onError: (error) => {
      pushToast({
        type: 'error',
        title: 'Could not cancel request',
        message: describeRequestError(error),
      });
    },
    onSettled: () => invalidate(),
  });
}
