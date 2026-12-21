import {
  IsIn,
  Matches,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class UpdateAccountStatusDto {
  @IsIn(['active', 'locked', 'disabled'])
  status!: 'active' | 'locked' | 'disabled';

  @ValidateIf((value: UpdateAccountStatusDto) => value.status !== 'active')
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  @Matches(/\S/)
  note?: string;
}
