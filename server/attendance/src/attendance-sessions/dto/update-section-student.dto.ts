import {
  IsDateString,
  IsEmail,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class UpdateSectionStudentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  fullname!: string;

  @IsOptional()
  @IsDateString({ strict: true })
  dateOfBirth?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  gender?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  cohort?: string | null;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}
