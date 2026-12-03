import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { errorDeCurp } from '../common/curp.util';

const URL_POR_DEFECTO = 'https://api.verificamex.com/identity/v1/validations/curp/renapo';
const VIGENCIA_CACHE_MS = 24 * 60 * 60 * 1000;

export interface ResultadoRenapo {
  /** no_disponible = no se pudo saber (sin token, sin red, error del proveedor); no significa que la CURP sea falsa. */
  estado: 'encontrada' | 'no_encontrada' | 'no_disponible';
  mensaje: string;
  datos?: {
    curp: string;
    nombres: string;
    primerApellido: string;
    segundoApellido: string;
    sexo: string;
    fechaNacimiento: string;
    entidad: string;
    statusCurp: string;
    statusCurpDesc: string;
  };
}

/** Consulta de CURP ante RENAPO a través de Verificamex (cada consulta consume tokens del contrato). */
@Injectable()
export class CurpService {
  private readonly log = new Logger(CurpService.name);
  /** Evita pagar dos veces la misma consulta. */
  private readonly cache = new Map<string, { hasta: number; resultado: ResultadoRenapo }>();

  async verificar(valor: string): Promise<ResultadoRenapo> {
    const curp = valor.trim().toUpperCase();
    // Lo mal formado no se manda: ni gasta tokens ni sale del servidor.
    const error = errorDeCurp(curp);
    if (error) throw new BadRequestException(error);

    const token = process.env.VERIFICAMEX_TOKEN?.trim();
    if (!token) return this.noDisponible('La consulta a RENAPO no está configurada (falta VERIFICAMEX_TOKEN)');

    const guardado = this.cache.get(curp);
    if (guardado && guardado.hasta > Date.now()) return guardado.resultado;

    try {
      const res = await fetch(process.env.VERIFICAMEX_URL?.trim() || URL_POR_DEFECTO, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ curp, pdf_required: false }),
        signal: AbortSignal.timeout(15_000),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cuerpo: any = await res.json().catch(() => null);
      if (!res.ok) {
        // La CURP no se escribe en el log: es un dato personal.
        this.log.warn(`Verificamex respondió ${res.status}: ${cuerpo?.message ?? 'sin mensaje'}`);
        return this.noDisponible(
          res.status === 401 ? 'Verificamex rechazó el token' : `Verificamex respondió ${res.status}: ${cuerpo?.message ?? 'sin detalle'}`,
        );
      }
      const ciudadano = cuerpo?.data?.citizen;
      const r = ciudadano?.registros?.[0];
      let resultado: ResultadoRenapo;
      if (r?.curp) {
        resultado = {
          estado: 'encontrada',
          mensaje: 'La CURP existe en RENAPO',
          datos: {
            curp: r.curp,
            nombres: r.nombres ?? '',
            primerApellido: r.primerApellido ?? '',
            segundoApellido: r.segundoApellido ?? '',
            sexo: r.sexo ?? '',
            fechaNacimiento: r.fechaNacimiento ?? '',
            entidad: r.entidad ?? '',
            statusCurp: r.statusCurp ?? '',
            statusCurpDesc: r.statusCurpDesc ?? '',
          },
        };
      } else if (ciudadano) {
        resultado = { estado: 'no_encontrada', mensaje: ciudadano.mensaje || 'RENAPO no encontró la CURP' };
      } else {
        return this.noDisponible('Verificamex respondió en un formato no esperado');
      }
      this.cache.set(curp, { hasta: Date.now() + VIGENCIA_CACHE_MS, resultado });
      return resultado;
    } catch (e) {
      this.log.warn(`No se pudo consultar Verificamex: ${e instanceof Error ? e.message : String(e)}`);
      return this.noDisponible('No se pudo conectar con Verificamex (revisa la salida a internet del servidor)');
    }
  }

  private noDisponible(mensaje: string): ResultadoRenapo {
    return { estado: 'no_disponible', mensaje };
  }
}
