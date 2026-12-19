import { Require } from './permissions/policy';
import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Require('public')
  @Get()
  getHello(): string {
    return this.appService.getHello();
  }
}
