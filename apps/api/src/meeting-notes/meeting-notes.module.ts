import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BoardGuard } from '../auth/board.guard';
import { MeetingNotesController } from './meeting-notes.controller';
import { MeetingNotesService } from './meeting-notes.service';

// Meeting notes & documents. AuthModule provides the guards/BoardService; BoardGuard is listed here
// so Nest can instantiate it for the board-only routes (PrismaService is global).
@Module({
  imports: [AuthModule],
  controllers: [MeetingNotesController],
  providers: [MeetingNotesService, BoardGuard],
})
export class MeetingNotesModule {}
