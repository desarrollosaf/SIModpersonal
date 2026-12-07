import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurpService } from './curp.service';
import { RfcService } from './rfc.service';

export class VerificarRfcDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(13)
  rfc: string;

  /** Para comparar con la que informe el SAT. */
  @IsOptional()
  @IsString()
  @MaxLength(18)
  curp?: string;
}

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
  constructor(
    private readonly curp: CurpService,
    private readonly rfc: RfcService,
  ) {}

  @Post('rfc')
  @HttpCode(200)
  verificarRfc(@Body() dto: VerificarRfcDto) {
    return this.rfc.verificar(dto.rfc, dto.curp);
  }

  @Post('verificar')
  @HttpCode(200)
  verificar(@Body() dto: VerificarCurpDto) {
    return this.curp.verificar(dto.curp);
  }
}
