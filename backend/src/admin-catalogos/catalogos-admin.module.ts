import { Module } from '@nestjs/common';
import { JwtAuthModule } from '../auth/jwt-auth.module';
import { CatalogosAdminController } from './catalogos-admin.controller';
import { CatalogosAdminService } from './catalogos-admin.service';

@Module({
  imports: [JwtAuthModule],
  controllers: [CatalogosAdminController],
  providers: [CatalogosAdminService],
})
export class CatalogosAdminModule {}
