import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceEntity, GameEntity, StreamProfileEntity, StreamSessionEntity } from '../database/entities';
import { DevicesModule } from '../devices/devices.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { RulesModule } from '../rules/rules.module';
import { IceServersService } from './ice-servers';
import { RtcGateway } from './rtc.gateway';
import { RtcSignallingService } from './rtc-signalling.service';
import { SessionsController } from './sessions.controller';
import { SessionsGateway } from './sessions.gateway';
import { SessionsService } from './sessions.service';

/** F5: session requests, the access rules check, host approval, game launch, end and history. */
@Module({
  imports: [
    TypeOrmModule.forFeature([StreamSessionEntity, DeviceEntity, GameEntity, StreamProfileEntity]),
    DevicesModule,
    RealtimeModule,
    RulesModule,
  ],
  controllers: [SessionsController],
  providers: [IceServersService, SessionsService, SessionsGateway, RtcSignallingService, RtcGateway],
  exports: [SessionsService, IceServersService],
})
export class SessionsModule {}
