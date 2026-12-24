import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateManagedAccountDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  fullname?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  unitId?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  cohort?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  academicYear?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(150)
  homeroomClass?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  studyMode?: string | null;

  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(50)
  username?: string;
}
