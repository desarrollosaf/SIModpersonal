import { Controller, Get, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ValidacionService } from './validacion.service';

const rfcDe = (req: Request) => ((req['user'] as { rfc?: string } | undefined)?.rfc ?? '').toString();

@Controller('validacion')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ValidacionController {
  constructor(private readonly validacion: ValidacionService) {}

  /** Movimientos de la quincena (altas, bajas, promociones, transferencias y licencias) con su estatus de envío. */
  @Get()
  @Roles('administrador', 'capturista', 'consulta')
  listar(@Query('anio', ParseIntPipe) anio: number, @Query('noQna', ParseIntPipe) noQna: number) {
    return this.validacion.listar(anio, noQna);
  }

  /** Movimientos pendientes por enviar a nómina (o con error), de todas las quincenas. */
  @Get('pendientes')
  @Roles('administrador', 'capturista', 'consulta')
  pendientes() {
    return this.validacion.pendientes();
  }

  /** Altas enviadas a nómina que aún no se registran en saf. */
  @Get('saf-pendientes')
  @Roles('administrador', 'capturista', 'consulta')
  pendientesSaf() {
    return this.validacion.pendientesSaf();
  }

  /** Reintenta el registro en saf (s_usuario y s_users) de las altas que quedaron pendientes. */
  @Post('reintentar-saf')
  @Roles('administrador')
  reintentarSaf(@Req() req: Request) {
    return this.validacion.registrarAltasEnSaf(rfcDe(req));
  }
}
