import { IsString, Matches, MaxLength } from 'class-validator';
export class UpdateMyProfileDto {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  fullname!: string;
}
