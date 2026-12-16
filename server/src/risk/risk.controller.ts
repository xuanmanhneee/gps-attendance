import {
  Controller,
  Get,
  Patch,
  Param,
  ParseIntPipe,
  Body,
  Query,
  Header,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { RiskService } from './risk.service';
import { ListRiskDto, ChangeRiskDto } from './dto/risk.dto';
@ApiTags('risk-flags')
@ApiBearerAuth()
@Controller('v0/risk-flags')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'organizer', 'participant')
export class RiskController {
  constructor(private readonly risk: RiskService) {}
  @Get('alerts')
  @Roles('admin', 'organizer')
  @Header('Cache-Control', 'private, no-store')
  alerts(@CurrentUser() actor: AuthenticatedUser) {
    return this.risk.alerts(actor);
  }
  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListRiskDto) {
    return this.risk.list(actor, query);
  }
  @Patch(':id')
  change(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ChangeRiskDto,
  ) {
    return this.risk.change(actor, id, body);
  }
}
