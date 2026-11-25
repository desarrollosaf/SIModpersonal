import { Module } from '@nestjs/common';
import { SafService } from './saf.service';

@Module({ providers: [SafService], exports: [SafService] })
export class SafModule {}
