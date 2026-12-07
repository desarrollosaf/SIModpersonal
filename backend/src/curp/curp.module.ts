import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CurpController } from './curp.controller';
import { CurpService } from './curp.service';
import { RfcService } from './rfc.service';

@Module({
  imports: [AuthModule],
  controllers: [CurpController],
  providers: [CurpService, RfcService],
})
export class CurpModule {}
