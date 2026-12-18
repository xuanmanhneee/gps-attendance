import { Require } from '../permissions/policy';
import {
  Controller,
  Get,
  Patch,
  Param,
  ParseIntPipe,
  Body,
  Query,
  Header,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { RiskService } from './risk.service';
import { ListRiskDto, ChangeRiskDto } from './dto/risk.dto';
@ApiTags('risk-flags')
@ApiBearerAuth()
@Controller('v2/risk-flags')
export class RiskController {
  constructor(private readonly risk: RiskService) {}
  @Require('risk.alerts')
  @Get('alerts')
  @Header('Cache-Control', 'private, no-store')
  alerts(@CurrentUser() actor: AuthenticatedUser) {
    return this.risk.alerts(actor);
  }
  @Require('risk.list')
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListRiskDto) {
    return this.risk.list(actor, query);
  }
  @Require('risk.change')
  @Patch(':id')
  change(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeRiskDto,
  ) {
    return this.risk.change(actor, id, body);
  }
}
