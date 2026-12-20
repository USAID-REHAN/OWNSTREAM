import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceEntity, PairingCodeEntity } from '../database/entities';
import { DeviceAccessTokens } from './device-access-tokens.service';
import { DeviceAuthService } from './device-auth.service';
import { DeviceEvents } from './device-events.service';
import { DeviceTokenService } from './device-token.service';
import { DeviceGuard } from './device.guard';
import { DevicesController } from './devices.controller';
import { DevicesService } from './devices.service';
import { HostDeviceService } from './host-device.service';
import { HostController } from './host.controller';
import { PairingService } from './pairing.service';

/** F2: pairing, device tokens and the device list. */
@Module({
  imports: [TypeOrmModule.forFeature([DeviceEntity, PairingCodeEntity])],
  controllers: [HostController, DevicesController],
  providers: [DeviceTokenService, DeviceAuthService, DeviceAccessTokens, DeviceGuard, DeviceEvents, PairingService, DevicesService, HostDeviceService],
  exports: [DeviceTokenService, DeviceAuthService, DeviceAccessTokens, DeviceGuard, DeviceEvents],
})
export class DevicesModule {}
