import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUrl, Length, MaxLength, NotContains, ValidateIf } from 'class-validator';

export class UpdateMeDto {
  /** Can be left out, but not null: every profile has a name. */
  @ValidateIf((_dto, value) => value !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 60)
  // Supabase cannot save this character.
  @NotContains('\0')
  displayName?: string;

  /** An https image address, or null to remove the avatar. */
  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  avatarUrl?: string | null;
}
