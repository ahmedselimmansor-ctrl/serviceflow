import { Injectable } from '@nestjs/common';
import type { ServiceRequestView } from '../requests/request.serializer';
import { NotificationsGateway } from './notifications.gateway';

@Injectable()
export class NotificationsService {
  constructor(private readonly gateway: NotificationsGateway) {}

  notifyRequestCreated(request: ServiceRequestView): void {
    this.gateway.emitRequestCreated(request);
  }

  notifyRequestAccepted(request: ServiceRequestView): void {
    this.gateway.emitRequestAccepted(request);
  }

  notifyRequestCompleted(request: ServiceRequestView): void {
    this.gateway.emitRequestCompleted(request);
  }

  notifyRequestCancelled(request: ServiceRequestView): void {
    this.gateway.emitRequestCancelled(request);
  }
}
