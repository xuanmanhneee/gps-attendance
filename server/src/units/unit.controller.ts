import { Require } from '../permissions/policy';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth } from '@nestjs/swagger';
import { UnitTreeResponse } from '@gps-attendance/shared';

import { CreateUnitDto } from './dto/create-unit.dto';
import { DeleteUnitDto } from './dto/delete-unit.dto';
import { UpdateUnitDto } from './dto/update-unit.dto';
import { Unit } from './unit.model';
import { UnitNode } from './unit-tree.model';
import { UnitService } from './units.service';

@ApiBearerAuth()
@Controller('v2/units')
export class UnitController {
  constructor(private readonly unitService: UnitService) {}

  @Require('unit.read')
  @Get()
  async findAll(): Promise<Unit[]> {
    return this.unitService.findAll();
  }

  @Require('unit.read')
  @Get('tree')
  async getTree(): Promise<UnitTreeResponse[]> {
    const forest = await this.unitService.getForest();

    return forest.trees.map((tree) => this.serialize(tree.root));
  }

  @Require('unit.preview')
  @Get(':id/delete-preview')
  deletePreview(@Param('id', ParseIntPipe) id: number) {
    return this.unitService.deletePreview(id);
  }

  @Require('unit.delete')
  @Delete(':id')
  delete(@Param('id', ParseIntPipe) id: number, @Body() input: DeleteUnitDto) {
    return this.unitService.delete(id, input.confirmation);
  }

  @Require('unit.read')
  @Get(':id')
  async findById(@Param('id', ParseIntPipe) id: number): Promise<Unit | null> {
    return this.unitService.findById(id);
  }

  @Require('unit.create')
  @Post()
  async create(@Body() input: CreateUnitDto): Promise<Unit> {
    return this.unitService.create(input);
  }

  @Require('unit.update')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() input: UpdateUnitDto,
  ): Promise<Unit> {
    return this.unitService.update(id, input);
  }

  private serialize(node: UnitNode): UnitTreeResponse {
    return {
      id: node.id,
      name: node.name,
      level: node.level,
      children: node.children.map((child) => this.serialize(child)),
    };
  }
}
