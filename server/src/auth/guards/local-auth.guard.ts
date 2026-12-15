import { ExecutionContext, Injectable, ValidationPipe } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { firstValueFrom, isObservable } from 'rxjs';
import { LoginDto } from '../dto/login.dto';

@Injectable()
export class LocalAuthGuard extends AuthGuard('local') {
  private readonly validation = new ValidationPipe();

  async canActivate(context: ExecutionContext) {
    // Passport đọc thông tin đăng nhập trước khi pipe của controller chạy.
    const { body } = context.switchToHttp().getRequest<Request>();
    await this.validation.transform(body, { type: 'body', metatype: LoginDto });
    const result = super.canActivate(context);
    return isObservable(result) ? firstValueFrom(result) : result;
  }
}
