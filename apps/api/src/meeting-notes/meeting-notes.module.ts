import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MeetingNotesController } from './meeting-notes.controller';
import { MeetingNotesService } from './meeting-notes.service';

// Meeting documents (Library + per-group Documents). AuthModule provides JwtAuthGuard + BoardService
// (the service decides board-vs-member writes); PrismaService is global.
@Module({
  imports: [AuthModule],
  controllers: [MeetingNotesController],
  providers: [MeetingNotesService],
})
export class MeetingNotesModule {}
