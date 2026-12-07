import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { MovimientosService } from './movimientos.service';
import { GuardarMovimientoDto } from './dto/guardar-movimiento.dto';
import { FiltroMovimientosDto } from './dto/filtro-movimientos.dto';

const rfcDe = (req: Request) =>
  ((req['user'] as { rfc?: string } | undefined)?.rfc ?? '').toString();

@Controller('movimientos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class MovimientosController {
  constructor(private readonly movimientos: MovimientosService) {}

  @Get()
  @Roles('administrador', 'capturista', 'consulta')
  listar(@Query() filtro: FiltroMovimientosDto) {
    return this.movimientos.listar(filtro);
  }

  /** Datos del puesto actual de una persona (para pre-llenar una promoción). */
  @Get('personas')
  @Roles('administrador', 'capturista', 'consulta')
  personas(@Query('q') q?: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.movimientos.listarPersonas(q, Number(page), Number(limit));
  }

  @Get('personas/:id')
  @Roles('administrador', 'capturista', 'consulta')
  persona(@Param('id', ParseIntPipe) id: number) {
    return this.movimientos.movimientosDePersona(id);
  }

  @Get('datos-puesto')
  @Roles('administrador', 'capturista')
  datosPuesto(@Query('curp') curp = '') {
    return this.movimientos.datosPuesto(curp);
  }

  /** Avisa si el RFC y la CURP de una alta coinciden y son únicos en saf (para mostrarlo antes de guardar). */
  @Get('verificar-identidad')
  @Roles('administrador', 'capturista')
  async verificarIdentidad(
    @Query('rfc') rfc = '',
    @Query('curp') curp = '',
    @Query('subtipo') subtipo = 'NUE',
    @Query('folio') folio?: string,
  ) {
    return { problemas: await this.movimientos.verificarIdentidad(rfc, curp, subtipo, folio) };
  }

  @Get('siguiente-folio')
  @Roles('administrador', 'capturista')
  siguienteFolio(@Query('anio') anio?: string) {
    return this.movimientos.siguienteFolio(anio);
  }

  @Get('exportar')
  @Roles('administrador', 'capturista', 'consulta')
  async exportar(@Query() filtro: FiltroMovimientosDto, @Res() res: Response) {
    const buffer = await this.movimientos.exportarExcel(filtro);
    res.set({
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="movimientos-personal.xlsx"',
    });
    res.send(buffer);
  }

  @Get(':folio')
  @Roles('administrador', 'capturista', 'consulta')
  obtener(@Param('folio') folio: string) {
    return this.movimientos.obtener(folio);
  }

  @Post()
  @Roles('administrador', 'capturista')
  crear(@Body() dto: GuardarMovimientoDto, @Req() req: Request) {
    return this.movimientos.crear(dto, rfcDe(req));
  }

  @Put(':folio')
  @Roles('administrador', 'capturista')
  actualizar(
    @Param('folio') folio: string,
    @Body() dto: GuardarMovimientoDto,
    @Req() req: Request,
  ) {
    return this.movimientos.actualizar(folio, dto, rfcDe(req));
  }
  @Delete(':folio')
  @Roles('administrador')
  eliminar(@Param('folio') folio: string, @Req() req: Request) {
    return this.movimientos.eliminar(folio, rfcDe(req));
  }
}
