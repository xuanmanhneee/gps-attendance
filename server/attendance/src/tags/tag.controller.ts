import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { TagService } from './tag.service';
import { CreateTagDto } from './dto/create-tag.dto';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { TagMapper } from './tag.mapper';
import { TagResponse } from '@gps-attendance/shared';

@ApiTags('Tags')
@ApiBearerAuth()
@Controller('tags')
@UseGuards(JwtAuthGuard)
export class TagController {
  constructor(private readonly tagService: TagService) {}

  /**
   * Create a new tag owned by the current user.
   */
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
  @Get(':id')
  @ApiOperation({ summary: 'Get tag by ID' })
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return user.role === 'admin'
      ? this.tagService.findById(id)
      : this.tagService.findByIdForOwner(id, user.userId);
  }

  /**
   * Get all user IDs assigned to a tag.
   */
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
  @Get('users/:userId/tags')
  @ApiOperation({ summary: 'Get tags assigned to a user' })
  findTagsByUser(
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (user.userId !== userId && user.role !== 'admin') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: "You cannot read another user's tags",
      });
    }
    return this.tagService.findTagsByUser(userId);
  }

  /**
   * Assign a tag to a user.
   */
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
  @Delete(':id')
  @ApiOperation({ summary: 'Delete tag' })
  delete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.tagService.delete(id, user.userId);
  }
}
