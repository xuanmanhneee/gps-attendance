import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FastifyHttpReply } from '../common/http/fastify-http.types';
import { HealthCheckResult, HealthService } from './health.service';
import { MonitoringService } from './monitoring.service';

@ApiTags('health')
@Controller(['health', 'v0/health'])
export class HealthController {
  constructor(
    private readonly healthService: HealthService,
    private readonly monitoringService: MonitoringService,
  ) {}

  @ApiOperation({
    summary: 'Kiểm tra trạng thái hệ thống: Database, Migrations, RAM, CPU',
  })
  @ApiResponse({
    status: 200,
    description: 'Hệ thống hoạt động bình thường',
  })
  @ApiResponse({
    status: 503,
    description:
      'Hệ thống có lỗi nghiêm trọng hoặc hàng đợi điểm danh đang quá tải',
  })
  @Get()
  async getHealth(@Res() res: FastifyHttpReply): Promise<void> {
    const result = await this.healthService.check();
    const httpStatus =
      result.status === 'error' || result.status === 'overloaded'
        ? HttpStatus.SERVICE_UNAVAILABLE
        : HttpStatus.OK;

    res.code(httpStatus).send(result);
  }

  @ApiOperation({ summary: 'Trả về metrics Prometheus để scrape cho Grafana' })
  @Get('metrics')
  async getMetrics(@Res() res: FastifyHttpReply): Promise<void> {
    const metrics = await this.monitoringService.getMetricsText();
    res.header('Content-Type', 'text/plain; version=0.7.0; charset=utf-8');
    res.send(metrics);
  }

  @ApiOperation({
    summary: 'Trả về cảnh báo realtime cho tỉ lệ check-in fail cao',
  })
  @Get('alerts')
  async getAlerts() {
    return this.monitoringService.getAlerts();
  }
}
