import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
  Res,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';

import {
  CreateIntegrationSessionDto,
  SyncUnitsDto,
  SyncUsersDto,
} from './dto/integration.dto';
import {
  IntegrationApiKeyGuard,
  IntegrationAuthenticatedRequest,
} from './integration-api-key.guard';
import { IntegrationService } from './integration.service';
import { FastifyHttpReply } from '../common/http/fastify-http.types';

@Controller('v1/integration')
@UseGuards(IntegrationApiKeyGuard)
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
export class IntegrationController {
  constructor(private readonly integrationService: IntegrationService) {}

  @Put('units')
  async syncUnits(@Body() body: SyncUnitsDto) {
    return {
      success: true,
      data: await this.integrationService.syncUnits(body),
    };
  }

  @Put('users')
  async syncUsers(@Body() body: SyncUsersDto) {
    return {
      success: true,
      data: await this.integrationService.syncUsers(body),
    };
  }

  @Post('sessions')
  async createSession(
    @Req() request: IntegrationAuthenticatedRequest,
    @Body() body: CreateIntegrationSessionDto,
    @Res({ passthrough: true }) response: FastifyHttpReply,
  ) {
    const outcome = await this.integrationService.createSession(
      request.integrationClient,
      body,
    );
    response.code(outcome.created ? HttpStatus.CREATED : HttpStatus.OK);
    return { success: true, data: outcome.session };
  }

  @Get('sessions/:externalId')
  async getSession(
    @Req() request: IntegrationAuthenticatedRequest,
    @Param('externalId') externalId: string,
  ) {
    return {
      success: true,
      data: await this.integrationService.getSession(
        request.integrationClient,
        externalId,
      ),
    };
  }

  @Get('sessions/:externalId/records')
  async getSessionRecords(
    @Req() request: IntegrationAuthenticatedRequest,
    @Param('externalId') externalId: string,
  ) {
    return {
      success: true,
      data: await this.integrationService.getSessionRecords(
        request.integrationClient,
        externalId,
      ),
    };
  }

  @Post('sessions/:externalId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelSession(
    @Req() request: IntegrationAuthenticatedRequest,
    @Param('externalId') externalId: string,
  ) {
    return {
      success: true,
      data: await this.integrationService.cancelSession(
        request.integrationClient,
        externalId,
      ),
    };
  }
}
