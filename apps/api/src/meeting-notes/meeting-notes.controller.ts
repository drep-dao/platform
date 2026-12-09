import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BoardGuard } from '../auth/board.guard';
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

// Meeting notes & documents. Reads are public (anyone can browse the library); every mutation is
// board-only (JwtAuthGuard + BoardGuard). `labels` / `probe-link` are declared before `:id` so they
// are not captured by the id route.
@Controller('meeting-notes')
export class MeetingNotesController {
  constructor(private readonly svc: MeetingNotesService) {}

  @Get()
  list(@Query('type') type?: string) {
    return this.svc.list(type);
  }

  @Get('labels')
  listLabels() {
    return this.svc.listLabels();
  }

  @Post('labels')
  @UseGuards(JwtAuthGuard, BoardGuard)
  createLabel(@Body() dto: SaveMeetingLabelDto) {
    return this.svc.createLabel(dto);
  }

  @Patch('labels/:id')
  @UseGuards(JwtAuthGuard, BoardGuard)
  updateLabel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveMeetingLabelDto) {
    return this.svc.updateLabel(id, dto);
  }

  @Delete('labels/:id')
  @UseGuards(JwtAuthGuard, BoardGuard)
  deleteLabel(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.deleteLabel(id);
  }

  @Post('probe-link')
  @UseGuards(JwtAuthGuard, BoardGuard)
  probeLink(@Body() dto: MeetingProbeLinkDto) {
    return this.svc.probeLink(dto.url);
  }

  @Post()
  @UseGuards(JwtAuthGuard, BoardGuard)
  create(@CurrentUser() ctx: AuthContext, @Body() dto: CreateMeetingDocDto) {
    return this.svc.create(ctx.userId, dto);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.getOne(id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, BoardGuard)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateMeetingDocDto) {
    return this.svc.update(id, dto);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, BoardGuard)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.svc.remove(id);
  }

  @Post(':id/attachments')
  @UseGuards(JwtAuthGuard, BoardGuard)
  addAttachment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetingAttachmentDto) {
    return this.svc.addAttachment(id, dto);
  }

  @Delete(':id/attachments/:attId')
  @UseGuards(JwtAuthGuard, BoardGuard)
  removeAttachment(@Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string) {
    return this.svc.removeAttachment(id, attId);
  }

  @Patch(':id/attachments/:attId')
  @UseGuards(JwtAuthGuard, BoardGuard)
  renameAttachment(@Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string, @Body() dto: MeetingRenameAttachmentDto) {
    return this.svc.renameAttachment(id, attId, dto.title);
  }

  @Get(':id/attachments/:attId/file')
  attachmentFile(@Param('id', ParseUUIDPipe) id: string, @Param('attId', ParseUUIDPipe) attId: string) {
    return this.svc.getAttachmentFile(id, attId);
  }
}
