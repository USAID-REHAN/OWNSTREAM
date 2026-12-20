import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LaunchType, RealtimeEvent } from '@ownstream/shared';
import { ArrayContains, FindOptionsWhere, ILike, IsNull, Repository } from 'typeorm';
import { DeviceEntity, GameEntity, StreamProfileEntity } from '../database/entities';
import { HostRegistry } from '../realtime/host-registry.service';
import { CoversService } from './covers.service';
import { AddGameDto, ChangeGameDto, ListGamesQuery, UpdateGameDto } from './dto/game.dto';
import { launchTargetError } from './launch-target';
import { RawgSearchResult, RawgService } from './rawg.service';

export const MAX_GAMES = 500;

/** How long a list of games waits for missing covers. Covers that take longer are there the next time. */
const COVER_WAIT_MS = 3_000;
/** Covers that are looked up at the same time. */
const COVERS_AT_ONCE = 4;

/** The PC that a request of the host app comes from. */
export type HostPc = Pick<DeviceEntity, 'id' | 'userId'>;

export interface GameView {
  id: string;
  title: string;
  rawgId: number | null;
  coverUrl: string | null;
  description: string | null;
  genres: string[];
  released: string | null;
  launch: LaunchType;
  launchTarget: string | null;
  hostDeviceId: string | null;
  profileId: string | null;
  isFavorite: boolean;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toGameView(g: GameEntity): GameView {
  return {
    id: g.id,
    title: g.title,
    rawgId: g.rawgId,
    coverUrl: g.coverUrl,
    description: g.description,
    genres: g.genres,
    released: g.released,
    launch: g.launch,
    launchTarget: g.launchTarget,
    hostDeviceId: g.hostDeviceId,
    profileId: g.profileId,
    isFavorite: g.isFavorite,
    notes: g.notes,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
  };
}

/** Escapes %, _ and \ so a search for "50%" matches the text, not a pattern. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * F3 game library. Every query is limited to the logged in user. Games are added, changed and removed only by
 * the host app on the PC they are installed on; the website plays them and keeps favourites and notes.
 */
@Injectable()
export class GamesService {
  private readonly logger = new Logger('Games');
  /** Games without a real cover that were looked up since the server started. */
  private readonly lookedUp = new Set<string>();

  constructor(
    @InjectRepository(GameEntity) private readonly games: Repository<GameEntity>,
    @InjectRepository(StreamProfileEntity) private readonly profiles: Repository<StreamProfileEntity>,
    private readonly rawg: RawgService,
    private readonly covers: CoversService,
    private readonly hosts: HostRegistry,
  ) {}

  // ---- The website ----------------------------------------------------------------------------------

  async list(userId: string, query: ListGamesQuery): Promise<GameView[]> {
    const where: FindOptionsWhere<GameEntity> = { userId };
    if (query.q) where.title = ILike(`%${escapeLike(query.q)}%`);
    if (query.favorite !== undefined) where.isFavorite = query.favorite;
    if (query.genre) where.genres = ArrayContains([query.genre]);
    if (query.hostDeviceId) where.hostDeviceId = query.hostDeviceId;
    const rows = await this.games.find({ where, order: { isFavorite: 'DESC', title: 'ASC' } });
    await this.addMissingCovers(rows);
    return rows.map(toGameView);
  }

  async update(userId: string, id: string, dto: UpdateGameDto): Promise<GameView> {
    const game = await this.games.findOneBy({ id, userId });
    if (!game) throw new NotFoundException('Game not found');
    if (dto.profileId && !(await this.profiles.findOneBy({ id: dto.profileId, userId }))) throw new NotFoundException('Stream profile not found');

    if (dto.profileId !== undefined) game.profileId = dto.profileId;
    if (dto.isFavorite !== undefined) game.isFavorite = dto.isFavorite;
    if (dto.notes !== undefined) game.notes = dto.notes;
    return toGameView(await this.games.save(game));
  }

  // ---- The host app ---------------------------------------------------------------------------------

  async search(query: string): Promise<RawgSearchResult[]> {
    return this.covers.onResults(query, await this.rawg.search(query));
  }

  async listOn(pc: HostPc): Promise<GameView[]> {
    const rows = await this.games.find({ where: this.on(pc), order: { title: 'ASC' } });
    await this.addMissingCovers(rows);
    return rows.map(toGameView);
  }

  async add(pc: HostPc, dto: AddGameDto): Promise<GameView> {
    this.assertLaunchTarget(dto.launch, dto.launchTarget);
    const count = await this.games.count({ where: { userId: pc.userId } });
    if (count >= MAX_GAMES) throw new BadRequestException(`Your library can hold at most ${MAX_GAMES} games`);
    await this.assertNew(pc, dto.launchTarget, dto.rawgId);

    const details = await this.details(dto);
    const title = dto.title ?? details.title;
    if (!title) throw new BadRequestException('Give a title, or a rawgId from the game search');
    const row = this.games.create({
      coverUrl: null,
      description: null,
      genres: [],
      released: null,
      rawgId: null,
      ...details,
      userId: pc.userId,
      hostDeviceId: pc.id,
      title,
      launch: dto.launch,
      launchTarget: dto.launchTarget,
      profileId: null,
      isFavorite: false,
      notes: null,
    });
    row.coverUrl = (await this.covers.find(row)) ?? row.coverUrl;
    return this.saved(await this.games.save(row));
  }

  async change(pc: HostPc, id: string, dto: ChangeGameDto): Promise<GameView> {
    const game = await this.games.findOneBy(this.on(pc, id));
    if (!game) throw new NotFoundException('Game not found');

    const launch = dto.launch ?? game.launch;
    const target = dto.launchTarget ?? game.launchTarget;
    if (target) this.assertLaunchTarget(launch, target);
    const newTarget = dto.launchTarget && dto.launchTarget.toLowerCase() !== game.launchTarget?.toLowerCase();
    const newMatch = dto.rawgId && dto.rawgId !== game.rawgId;
    if (newTarget || newMatch) await this.assertNew(pc, newTarget ? (target ?? '') : '', newMatch ? dto.rawgId : undefined, game.id);

    if (dto.rawgId) Object.assign(game, await this.details(dto));
    if (dto.title) game.title = dto.title;
    game.launch = launch;
    game.launchTarget = target;
    // A game that said "any of my PCs" now has a program on this one.
    if (dto.launchTarget) game.hostDeviceId = pc.id;
    if (dto.rawgId || dto.launchTarget) game.coverUrl = (await this.covers.find(game)) ?? game.coverUrl;
    return this.saved(await this.games.save(game));
  }

  async remove(pc: HostPc, id: string): Promise<void> {
    const game = await this.games.findOneBy(this.on(pc, id));
    if (!game) throw new NotFoundException('Game not found');
    await this.games.delete({ id: game.id, userId: pc.userId });
    this.changed(pc.userId);
  }

  // ---- Shared parts ---------------------------------------------------------------------------------

  /** Games of this PC, and older ones that were saved for "any of my PCs". */
  private on(pc: HostPc, id?: string): FindOptionsWhere<GameEntity>[] {
    const mine = { userId: pc.userId, ...(id ? { id } : {}) };
    return [
      { ...mine, hostDeviceId: pc.id },
      { ...mine, hostDeviceId: IsNull() },
    ];
  }

  private async details(dto: { rawgId?: number; title?: string }): Promise<Partial<GameEntity>> {
    if (!dto.rawgId) return {};
    try {
      const { rawgId, title, coverUrl, description, genres, released } = await this.rawg.detail(dto.rawgId);
      return { rawgId, title, coverUrl, description, genres, released };
    } catch (err) {
      // RAWG down or over its limit: the game can still be added by hand (section 13.1).
      if (!dto.title) throw err;
      return { rawgId: dto.rawgId };
    }
  }

  /**
   * A PC sees its own games and those saved for any PC (also the games it had before it was paired again),
   * so a game counts as there when it is in either. The same program, link or game of the search is one game.
   */
  private async assertNew(pc: HostPc, launchTarget: string, rawgId?: number, except?: string): Promise<void> {
    const where = this.on(pc).flatMap((place) => [
      ...(launchTarget ? [{ ...place, launchTarget: ILike(escapeLike(launchTarget)) }] : []),
      ...(rawgId ? [{ ...place, rawgId }] : []),
    ]);
    if (where.length === 0) return;
    const twins = await this.games.find({ where, select: { id: true, title: true }, take: 2 });
    const twin = twins.find((game) => game.id !== except);
    if (twin) throw new ConflictException(`This is already in your library as ${twin.title}`);
  }

  private saved(game: GameEntity): GameView {
    this.changed(game.userId);
    return toGameView(game);
  }

  /** Open browser tabs load the list again. */
  private changed(userId: string): void {
    this.hosts.emitToUser(userId, RealtimeEvent.GamesChanged, {});
  }

  /** Gives games from before real covers existed their cover. Each one is looked up once per server start. */
  private async addMissingCovers(rows: GameEntity[]): Promise<void> {
    const waiting = rows.filter((game) => this.covers.needsCover(game) && !this.lookedUp.has(game.id));
    if (waiting.length === 0) return;
    waiting.forEach((game) => this.lookedUp.add(game.id));
    const worker = async () => {
      for (let game = waiting.shift(); game; game = waiting.shift()) {
        const coverUrl = await this.covers.find(game);
        if (!coverUrl) continue;
        game.coverUrl = coverUrl;
        await this.games.update({ id: game.id }, { coverUrl });
      }
    };
    const work = Promise.all(Array.from({ length: COVERS_AT_ONCE }, worker)).catch((err: Error) => this.logger.warn(`Covers were not saved: ${err.message}`));
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, COVER_WAIT_MS)))]);
    clearTimeout(timer);
  }

  private assertLaunchTarget(launch: LaunchType, target: string): void {
    const error = launchTargetError(launch, target);
    if (error) throw new BadRequestException(error);
  }
}
