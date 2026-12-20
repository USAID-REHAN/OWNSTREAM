import { StreamEngine, USABLE_ENGINES } from '@ownstream/shared';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

/** Every field is optional; only the fields sent are changed. */
export class UpdateStreamProfileDto {
  @IsOptional()
  @IsString()
  @Length(1, 40)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(640)
  @Max(3840)
  width?: number;

  @IsOptional()
  @IsInt()
  @Min(360)
  @Max(2160)
  height?: number;

  @IsOptional()
  @IsInt()
  @Min(15)
  @Max(120)
  frameRate?: number;

  @IsOptional()
  @IsInt()
  @Min(1000)
  @Max(60000)
  bitrateKbps?: number;

  @IsOptional()
  @IsIn(USABLE_ENGINES, { message: 'Pro mode was removed. Only the stream in the browser is left' })
  engine?: StreamEngine;
}
