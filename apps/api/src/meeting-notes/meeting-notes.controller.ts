import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type AuthContext } from '../auth/current-user.decorator';
import { MeetingNotesService } from './meeting-notes.service';
import {
  CreateMeetingDocDto,
  MeetingAttachmentDto,
  MeetingProbeLinkDto,
  MeetingRenameAttachmentDto,
  SaveMeetingLabelDto,
  UpdateMeetingDocDto,
} from './dto';

// Meeting documents (Library + per-group "Documents"). Reads are public; every mutation requires auth
// and the service enforces the right to write (board for the Library '' scope, an admitted group
// member for a group scope). `labels` / `probe-link` are declared before `:id`.
@Controller('meeting-notes')
export class MeetingNotesController {
  constructor(private readonly svc: MeetingNotesService) {}

  @Get()
  list(@Query('type') type?: string, @Query('group') group?: string) {
    return this.svc.list(group, type);
  }

  @Get('labels')
  listLabels(@Query('group') group?: string) {
    return this.svc.listLabels(group);
  }

  @Post('labels')
  @UseGuards(JwtAuthGuard)
  createLabel(@CurrentUser() ctx: AuthContext, @Body() dto: SaveMeetingLabelDto) {
    return this.svc.createLabel(ctx.userId, dto);
  }

  @Patch('labels/:id')
  @UseGuards(JwtAuthGuard)
  updateLabel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveMeetingLabelDto) {
    return this.svc.updateLabel(ctx.userId, id, dto);
  }

  @Delete('labels/:id')
  @UseGuards(JwtAuthGuard)
  deleteLabel(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteLabel(ctx.userId, id);
  }

  @Post('probe-link')
  @UseGuards(JwtAuthGuard)
  probeLink(@Body() dto: MeetingProbeLinkDto) {
    return this.svc.probeLink(dto.url);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateMeetingDocDto) {
    return this.svc.create(ctx.userId, dto);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard)
  update(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMeetingDocDto) {
    return this.svc.update(ctx.userId, id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  remove(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(ctx.userId, id);
  }

  @Post(':id/attachments')
  @UseGuards(JwtAuthGuard)
  addAttachment(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetingAttachmentDto) {
    return this.svc.addAttachment(ctx.userId, id, dto);
  }

  @Delete(':id/attachments/:attId')
  @UseGuards(JwtAuthGuard)
  removeAttachment(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string) {
    return this.svc.removeAttachment(ctx.userId, id, attId);
  }

  @Patch(':id/attachments/:attId')
  @UseGuards(JwtAuthGuard)
  renameAttachment(@CurrentUser() ctx: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string, @Body() dto: MeetingRenameAttachmentDto) {
    return this.svc.renameAttachment(ctx.userId, id, attId, dto.title);
  }

  @Get(':id/attachments/:attId/file')
  attachmentFile(@Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string) {
    return this.svc.getAttachmentFile(id, attId);
  }
}
