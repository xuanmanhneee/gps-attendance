// create-account-with-user.dto.ts
import {
  IsString,
  IsInt,
  IsNotEmpty,
  MinLength,
  MaxLength,
} from 'class-validator';

export class CreateAccountWithUserDto {
  @IsString()
  @IsNotEmpty()
  code!: string;

  @IsString()
  @IsNotEmpty()
  fullname!: string;

  @IsInt()
  unitId!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  username!: string;

  @IsString()
  @MinLength(6)
  @MaxLength(100)
  password!: string;
}
