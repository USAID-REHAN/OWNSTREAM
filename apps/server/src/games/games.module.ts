import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GameEntity, StreamProfileEntity } from '../database/entities';
import { DevicesModule } from '../devices/devices.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { CoversService } from './covers.service';
import { GamesController } from './games.controller';
import { GamesService } from './games.service';
import { HostGamesController } from './host-games.controller';
import { RawgService } from './rawg.service';
import { SteamCoversService } from './steam-covers.service';

/** F3: the game library, RAWG search, covers and launch target checks. */
@Module({
  imports: [TypeOrmModule.forFeature([GameEntity, StreamProfileEntity]), DevicesModule, RealtimeModule],
  controllers: [GamesController, HostGamesController],
  providers: [GamesService, RawgService, SteamCoversService, CoversService],
  exports: [GamesService],
})
export class GamesModule {}
