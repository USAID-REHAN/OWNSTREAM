import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { DeviceIdentity } from './device-access-tokens.service';
import type { DeviceRequest } from './device.guard';

/** The paired host that DeviceGuard put on the request: its id and the id of its account. */
export const CurrentDevice = createParamDecorator((_data: unknown, ctx: ExecutionContext): DeviceIdentity => {
  const request = ctx.switchToHttp().getRequest<DeviceRequest>();
  if (!request.device) {
    throw new UnauthorizedException();
  }
  return request.device;
});
