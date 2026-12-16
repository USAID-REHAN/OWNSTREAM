import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/current-user.decorator';
import { ListGamesQuery, UpdateGameDto } from './dto/game.dto';
import { GamesService, GameView } from './games.service';

/** The library as the website sees it. Games are added and removed on the PC (see HostGamesController). */
@Controller('games')
export class GamesController {
  constructor(private readonly games: GamesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListGamesQuery): Promise<GameView[]> {
    return this.games.list(user.id, query);
  }

  @Patch(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGameDto,
  ): Promise<GameView> {
    return this.games.update(user.id, id, dto);
  }
}
