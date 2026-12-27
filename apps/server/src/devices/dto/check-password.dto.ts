import { IsString, Length } from 'class-validator';

/** Sent by a paired PC to unlock its screen. Never written to a log. */
export class CheckPasswordDto {
  @IsString()
  @Length(1, 200)
  password: string;
}
