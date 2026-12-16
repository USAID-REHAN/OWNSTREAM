import { LAUNCH_TYPES, LaunchType } from '@ownstream/shared';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, MaxLength, Min } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * Add a game from the host app. With rawgId, the title, cover, description and genres are copied from RAWG
 * once. Without it (or when RAWG is down), the title is entered by hand. The PC is always the one that asks.
 */
export class AddGameDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  rawgId?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  title?: string;

  @IsIn(LAUNCH_TYPES)
  launch: LaunchType;

  @Transform(trim)
  @IsString()
  @Length(1, 500)
  launchTarget: string;
}

/** What the host app can change later. A new rawgId brings the title, cover and details of that game. */
export class ChangeGameDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  rawgId?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  title?: string;

  @IsOptional()
  @IsIn(LAUNCH_TYPES)
  launch?: LaunchType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 500)
  launchTarget?: string;
}

/**
 * What the website can change: only how the game is played from there. Which games exist and which program
 * they start is decided on the PC. null clears an optional field.
 */
export class UpdateGameDto {
  @IsOptional()
  @IsUUID()
  profileId?: string | null;

  @IsOptional()
  @IsBoolean()
  isFavorite?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string | null;
}

/** GET /api/games filters. */
export class ListGamesQuery {
  /** Part of the title. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  favorite?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  genre?: string;

  @IsOptional()
  @IsUUID()
  hostDeviceId?: string;
}

/** GET /api/host/games/search?q= */
export class SearchGamesQuery {
  @Transform(trim)
  @IsString()
  @Length(2, 100)
  q: string;
}
