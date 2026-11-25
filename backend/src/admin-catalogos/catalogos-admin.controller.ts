import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { CatalogosAdminService } from './catalogos-admin.service';

const rfcDe = (req: Request) => ((req['user'] as { rfc?: string } | undefined)?.rfc ?? '').toString();

/** Administración de catálogos (solo administradores). */
@Controller('admin/catalogos')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('administrador')
export class CatalogosAdminController {
  constructor(private readonly servicio: CatalogosAdminService) {}

  @Get()
  lista() {
    return this.servicio.listaCatalogos();
  }

  @Get(':catalogo/meta')
  meta(@Param('catalogo') catalogo: string) {
    return this.servicio.meta(catalogo);
  }

  @Get(':catalogo')
  listar(@Param('catalogo') catalogo: string, @Query() query: Record<string, string>) {
    const { search, page, limit, ...resto } = query;
    const filtros = Object.fromEntries(
      Object.entries(resto).filter(([k]) => k.startsWith('f_')).map(([k, v]) => [k.slice(2), v]),
    );
    return this.servicio.listar(catalogo, { search, page: page ? +page : 1, limit: limit ? +limit : 20, filtros });
  }

  @Get(':catalogo/:id/historial')
  historial(@Param('catalogo') catalogo: string, @Param('id') id: string) {
    return this.servicio.historial(catalogo, id);
  }

  @Post(':catalogo')
  crear(@Req() req: Request, @Param('catalogo') catalogo: string, @Body() datos: Record<string, unknown>) {
    return this.servicio.crear(catalogo, datos, rfcDe(req));
  }

  @Put(':catalogo/:id')
  actualizar(@Req() req: Request, @Param('catalogo') catalogo: string, @Param('id') id: string, @Body() datos: Record<string, unknown>) {
    return this.servicio.actualizar(catalogo, id, datos, rfcDe(req));
  }

  @Delete(':catalogo/:id')
  eliminar(@Req() req: Request, @Param('catalogo') catalogo: string, @Param('id') id: string) {
    return this.servicio.eliminar(catalogo, id, rfcDe(req));
  }
}
