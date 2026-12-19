import { LoginPermissions, type LoginAccess } from '@gps-attendance/shared';
// create-account-with-user.dto.ts
import {
  IsIn,
  Matches,
  IsString,
  IsInt,
  IsNotEmpty,
  MinLength,
  MaxLength,
} from 'class-validator';

export class CreateAccountWithUserDto {
  @IsIn(LoginPermissions)
  login!: LoginAccess;
  @Matches(/\S/)
  @IsString()
  @IsNotEmpty()
  code!: string;

  @Matches(/\S/)
  @IsString()
  @IsNotEmpty()
  fullname!: string;

  @IsInt()
  unitId!: number;

  @Matches(/\S/)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  username!: string;

  @Matches(/\S/)
  @IsString()
  @MinLength(6)
  @MaxLength(100)
  password!: string;
}
