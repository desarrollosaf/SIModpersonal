import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurpService } from './curp.service';

export class VerificarCurpDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(18)
  curp: string;
}

/** POST (y no GET) para que la CURP no quede en las URLs de los logs. */
@Controller('curp')
@UseGuards(JwtAuthGuard)
export class CurpController {
  constructor(private readonly curp: CurpService) {}

  @Post('verificar')
  @HttpCode(200)
  verificar(@Body() dto: VerificarCurpDto) {
    return this.curp.verificar(dto.curp);
  }
}
