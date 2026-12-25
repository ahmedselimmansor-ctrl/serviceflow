import { Injectable } from '@nestjs/common';
import type { RequestPreviewView, ServiceRequestView } from '../requests/request.serializer';
import { NotificationsGateway } from './notifications.gateway';

@Injectable()
export class NotificationsService {
  constructor(private readonly gateway: NotificationsGateway) {}

  async notifyRequestCreated(request: RequestPreviewView): Promise<void> {
    await this.gateway.emitRequestCreated(request);
  }

  async notifyRequestAccepted(request: ServiceRequestView): Promise<void> {
    await this.gateway.emitRequestAccepted(request);
  }

  async notifyRequestCompleted(request: ServiceRequestView): Promise<void> {
    await this.gateway.emitRequestCompleted(request);
  }

  async notifyRequestCancelled(request: ServiceRequestView): Promise<void> {
    await this.gateway.emitRequestCancelled(request);
  }
}
