import { ArrayMaxSize, ArrayMinSize, IsArray, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { NominaApiKeyGuard } from './guards/nomina-api-key.guard';
import { ValidacionService } from './validacion.service';

const SISTEMA = 'NOMINA';

export class ConfirmarEnvioDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  folios: string[];
}

export class RechazarEnvioDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(10)
  folio: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(250)
  motivo: string;
}

/**
 * API para el sistema de nómina (se autentica con la llave x-api-key):
 *  1. GET  /nomina/movimientos            movimientos con estatus 0 = pendiente (con sus percepciones)
 *  2. POST /nomina/movimientos/confirmar  nómina avisa qué folios ya tomó -> pasan a estatus 1 = enviado
 *  3. POST /nomina/movimientos/rechazar   nómina rechaza un folio -> sigue en 0 y se guarda su motivo
 */
@Controller('nomina/movimientos')
@UseGuards(NominaApiKeyGuard)
export class NominaController {
  constructor(private readonly validacion: ValidacionService) {}

  @Get()
  pendientes(@Query('limite') limite?: string) {
    return this.validacion.pendientesParaNomina(limite ? Number(limite) : undefined);
  }

  @Post('confirmar')
  confirmar(@Body() dto: ConfirmarEnvioDto) {
    return this.validacion.confirmarDeNomina(dto.folios, SISTEMA);
  }

  @Post('rechazar')
  rechazar(@Body() dto: RechazarEnvioDto) {
    return this.validacion.rechazarDeNomina(dto.folio, dto.motivo, SISTEMA);
  }
}
