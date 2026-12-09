import { IsEmail, MaxLength } from 'class-validator';
import type { RequestPasswordResetRequest } from '@gps-attendance/shared';

export class ForgotPasswordRequestDto implements RequestPasswordResetRequest {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}
