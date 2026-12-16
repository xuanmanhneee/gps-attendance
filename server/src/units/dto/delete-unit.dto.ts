import { IsString, MaxLength } from 'class-validator';

export class DeleteUnitDto {
  @IsString()
  @MaxLength(32)
  confirmation!: string;
}
