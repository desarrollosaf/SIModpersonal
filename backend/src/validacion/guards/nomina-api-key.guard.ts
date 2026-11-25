import { CanActivate, ExecutionContext, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import type { Request } from 'express';

/**
 * Acceso del sistema de nómina: no es un usuario con sesión, sino otro sistema que consulta la API con una
 * llave compartida (variable NOMINA_API_KEY), enviada en el encabezado x-api-key.
 */
@Injectable()
export class NominaApiKeyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const esperada = process.env.NOMINA_API_KEY ?? '';
    if (!esperada) throw new ServiceUnavailableException('La integración con nómina no está configurada');
    const recibida = String(context.switchToHttp().getRequest<Request>().headers['x-api-key'] ?? '');
    const a = Buffer.from(recibida);
    const b = Buffer.from(esperada);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Llave de nómina inválida');
    return true;
  }
}
