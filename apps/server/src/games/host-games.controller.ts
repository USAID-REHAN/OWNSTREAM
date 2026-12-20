import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../auth/public.decorator';
import type { DeviceIdentity } from '../devices/device-access-tokens.service';
import { CurrentDevice } from '../devices/current-device.decorator';
import { DeviceGuard } from '../devices/device.guard';
import { AddGameDto, ChangeGameDto, SearchGamesQuery } from './dto/game.dto';
import { GamesService, GameView } from './games.service';
import { RawgSearchResult } from './rawg.service';

/**
 * The library of one PC, managed in the host app on that PC. The device token says which PC and account it
 * is, so a browser login can never decide which program a PC starts.
 */
@Public()
@UseGuards(DeviceGuard)
@Controller('host/games')
export class HostGamesController {
  constructor(private readonly games: GamesService) {}

  @Get()
  async list(@CurrentDevice() pc: DeviceIdentity): Promise<{ games: GameView[] }> {
    return { games: await this.games.listOn(pc) };
  }

  /** Searches RAWG through the server, so the API key never reaches the PC. */
  @Get('search')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async search(@Query() query: SearchGamesQuery): Promise<{ results: RawgSearchResult[] }> {
    return { results: await this.games.search(query.q) };
  }

  @Post()
  add(@CurrentDevice() pc: DeviceIdentity, @Body() dto: AddGameDto): Promise<GameView> {
    return this.games.add(pc, dto);
  }

  @Patch(':id')
  change(@CurrentDevice() pc: DeviceIdentity, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeGameDto): Promise<GameView> {
    return this.games.change(pc, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@CurrentDevice() pc: DeviceIdentity, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.games.remove(pc, id);
  }
}
