import { Require } from '../permissions/policy';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { TagService } from './tag.service';
import { CreateTagDto } from './dto/create-tag.dto';

import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { TagMapper } from './tag.mapper';
import { TagResponse } from '@gps-attendance/shared';

@ApiTags('Tags')
@ApiBearerAuth()
@Controller('v2/tags')
export class TagController {
  constructor(private readonly tagService: TagService) {}

  /**
   * Create a new tag owned by the current user.
   */
  @Require('tag.create')
  @Post()
  @ApiOperation({ summary: 'Create a tag' })
  async create(
    @Body() dto: CreateTagDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<TagResponse> {
    const tag = await this.tagService.create(dto.name, user.userId);
    return TagMapper.toResponse(tag);
  }

  /**
   * Get all tags owned by the current user.
   */
  @Require('tag.read')
  @Get()
  @ApiOperation({ summary: 'Get my tags' })
  async findMine(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<TagResponse[]> {
    const tags = await this.tagService.findByOwner(user.userId);
    return TagMapper.toResponses(tags);
  }

  /**
   * Get a tag by ID.
   */
  @Require('tag.read')
  @Get(':id')
  @ApiOperation({ summary: 'Get tag by ID' })
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.getOwned(id, user.userId);
  }

  /**
   * Get all user IDs assigned to a tag.
   */
  @Require('tag.members')
  @Get(':tagId/users')
  @ApiOperation({ summary: 'Get users assigned to a tag' })
  async findUsersByTag(
    @Param('tagId', ParseIntPipe) tagId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return await this.tagService.getUserIdsByTag(tagId, user.userId);
  }

  /**
   * Get all tags assigned to a user.
   */
  @Require('tag.read')
  @Get('users/:userId/tags')
  @ApiOperation({ summary: 'Get tags assigned to a user' })
  findTagsByUser(
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.findTagsByUserOwnedBy(userId, user.userId);
  }

  /**
   * Assign a tag to a user.
   */
  @Require('tag.assign')
  @Post(':tagId/users/:userId')
  @ApiOperation({ summary: 'Assign tag to user' })
  assignUser(
    @Param('tagId', ParseIntPipe) tagId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.assignToUser(tagId, userId, user.userId);
  }

  /**
   * Remove a tag from a user.
   */
  @Require('tag.unassign')
  @Delete(':tagId/users/:userId')
  @ApiOperation({ summary: 'Unassign tag from user' })
  unassignUser(
    @Param('tagId', ParseIntPipe) tagId: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.unassignFromUser(tagId, userId, user.userId);
  }

  /**
   * Delete a tag.
   */
  @Require('tag.delete')
  @Delete(':id')
  @ApiOperation({ summary: 'Delete tag' })
  delete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.delete(id, user.userId);
  }
}
