import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { consumeSelfAction } from '../lib/selfActions';
import { createSocket } from '../lib/socket';
import type { ServiceRequest } from '../types';

export type SocketStatus = 'connecting' | 'connected' | 'disconnected';

interface FeedChangedEvent {
  id: string;
  status: ServiceRequest['status'];
  action: 'accepted' | 'cancelled';
}

/**
 * Connects to the authenticated Socket.IO gateway while a dashboard is mounted.
 * Incoming events invalidate React Query caches so every list/detail stays live,
 * and meaningful changes are surfaced as toasts.
 */
export function useRequestSocket(): SocketStatus {
  const { token, user, expireSession } = useAuth();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [status, setStatus] = useState<SocketStatus>('connecting');
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;

  const userId = user?.id;
  const userRole = user?.role;

  useEffect(() => {
    if (!token || !userId || !userRole) {
      setStatus('disconnected');
      return undefined;
    }

    setStatus('connecting');
    const socket = createSocket(token);

    const invalidateRequests = () => {
      void queryClient.invalidateQueries({ queryKey: ['requests'] });
    };

    const expireSocketSession = () => {
      // The JWT expired or the account was disabled: stop retrying forever
      // and surface the same session-expired flow as an API 401.
      socket.disconnect();
      expireSession(token);
    };

    const handleConnect = () => {
      setStatus('connected');
      // Catch up on anything missed while the socket was reconnecting.
      invalidateRequests();
    };
    const handleDisconnect = () => setStatus('disconnected');
    const handleUnauthorized = () => {
      setStatus('disconnected');
      expireSocketSession();
    };
    const handleConnectError = (error: Error) => {
      setStatus('disconnected');
      if (error?.message === 'UNAUTHORIZED') {
        expireSocketSession();
      }
    };

    const handleCreated = (request: ServiceRequest) => {
      invalidateRequests();
      // The backend only sends this event to the providers room.
      pushToastRef.current({
        type: 'info',
        title: 'New pending request',
        message: `${request.reference} · ${request.pickup.label ?? 'Pickup location'}`,
        duration: 5000,
      });
    };

    const handleAccepted = (request: ServiceRequest) => {
      invalidateRequests();
      // Delivered to the owning customer's room.
      pushToastRef.current({
        type: 'success',
        title: 'Your request was accepted',
        message: `${request.assignedProvider?.fullName ?? 'A provider'} accepted ${request.reference}.`,
      });
    };

    const handleAssigned = (request: ServiceRequest) => {
      invalidateRequests();
      if (!consumeSelfAction('assigned', request.id)) {
        pushToastRef.current({
          type: 'success',
          title: 'Job assigned to you',
          message: `${request.reference} is now in your active jobs.`,
        });
      }
    };

    const handleCompleted = (request: ServiceRequest) => {
      invalidateRequests();
      if (userRole === 'CUSTOMER') {
        pushToastRef.current({
          type: 'success',
          title: 'Request completed',
          message: `${request.assignedProvider?.fullName ?? 'Your provider'} marked ${request.reference} as completed.`,
        });
      } else if (!consumeSelfAction('completed', request.id)) {
        pushToastRef.current({
          type: 'success',
          title: 'Request completed',
          message: `${request.reference} was marked as completed.`,
        });
      }
    };

    const handleCancelled = (request: ServiceRequest) => {
      invalidateRequests();
      if (userRole === 'CUSTOMER' && !consumeSelfAction('cancelled', request.id)) {
        pushToastRef.current({
          type: 'info',
          title: 'Request cancelled',
          message: `${request.reference} was cancelled before a provider accepted it.`,
        });
      }
    };

    const handleFeedChanged = (_payload: FeedChangedEvent) => {
      // Providers who did not win the request only get this minimal signal and
      // refetch through their role-scoped REST endpoints.
      invalidateRequests();
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('UNAUTHORIZED', handleUnauthorized);
    socket.on('request.created', handleCreated);
    socket.on('request.accepted', handleAccepted);
    socket.on('request.assigned', handleAssigned);
    socket.on('request.completed', handleCompleted);
    socket.on('request.cancelled', handleCancelled);
    socket.on('request.feed.changed', handleFeedChanged);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('UNAUTHORIZED', handleUnauthorized);
      socket.off('request.created', handleCreated);
      socket.off('request.accepted', handleAccepted);
      socket.off('request.assigned', handleAssigned);
      socket.off('request.completed', handleCompleted);
      socket.off('request.cancelled', handleCancelled);
      socket.off('request.feed.changed', handleFeedChanged);
      socket.disconnect();
    };
  }, [token, userId, userRole, queryClient, expireSession]);

  return status;
}
