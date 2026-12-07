import { BadRequestException, Injectable, Logger } from '@nestjs/common';

const URL_BASE = 'https://api.verificamex.com/identity/v1/miscellaneous/sat/rfc-data/';
const VIGENCIA_CACHE_MS = 24 * 60 * 60 * 1000;
/** RFC de persona física con homoclave: 4 letras, fecha AAMMDD y 3 caracteres. */
const FORMA = /^[A-ZÑ&]{4}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[A-Z\d]{3}$/;

export interface ResultadoRfc {
  /** no_disponible = no se pudo saber; no significa que el RFC sea falso. */
  estado: 'valido' | 'invalido' | 'no_disponible';
  mensaje: string;
  nombre?: string;
  /** null = el SAT no informó la CURP, así que no se pudo comparar. */
  coincideCurp?: boolean | null;
}

interface DatosSat {
  valido: boolean;
  nombre: string;
  curp: string | null;
}

/** Validación del RFC ante el SAT a través de Verificamex (cada consulta consume 5 tokens). */
@Injectable()
export class RfcService {
  private readonly log = new Logger(RfcService.name);
  private readonly cache = new Map<string, { hasta: number; datos: DatosSat }>();

  async verificar(valor: string, curp?: string): Promise<ResultadoRfc> {
    const rfc = valor.trim().toUpperCase();
    if (!FORMA.test(rfc)) throw new BadRequestException('El RFC debe estar completo: 13 caracteres, con homoclave');

    const token = process.env.VERIFICAMEX_TOKEN?.trim();
    if (!token) return this.noDisponible('La consulta al SAT no está configurada (falta VERIFICAMEX_TOKEN)');

    const guardado = this.cache.get(rfc);
    if (guardado && guardado.hasta > Date.now()) return this.responder(guardado.datos, curp);

    try {
      const res = await fetch(URL_BASE + encodeURIComponent(rfc), {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(20_000),
      });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const cuerpo: any = await res.json().catch(() => null);
      if (!res.ok) {
        // El RFC no se escribe en el log: es un dato personal.
        this.log.warn(`Verificamex (RFC) respondió ${res.status}: ${cuerpo?.message ?? 'sin mensaje'}`);
        return this.noDisponible(
          res.status === 401 ? 'Verificamex rechazó el token' : `Verificamex respondió ${res.status}: ${cuerpo?.message ?? 'sin detalle'}`,
        );
      }
      if (typeof cuerpo?.rfc?.es_valido !== 'boolean') return this.noDisponible('Verificamex respondió en un formato no esperado');
      const datos: DatosSat = { valido: cuerpo.rfc.es_valido, nombre: cuerpo.rfc.razon_social ?? '', curp: cuerpo.curp ?? null };
      this.cache.set(rfc, { hasta: Date.now() + VIGENCIA_CACHE_MS, datos });
      return this.responder(datos, curp);
    } catch (e) {
      this.log.warn(`No se pudo consultar Verificamex (RFC): ${e instanceof Error ? e.message : String(e)}`);
      return this.noDisponible('No se pudo conectar con Verificamex (revisa la salida a internet del servidor)');
    }
  }

  private responder(d: DatosSat, curp?: string): ResultadoRfc {
    if (!d.valido) return { estado: 'invalido', mensaje: 'El SAT no reconoce ese RFC como válido' };
    const coincideCurp = d.curp && curp ? d.curp.toUpperCase() === curp.trim().toUpperCase() : null;
    return {
      estado: 'valido',
      mensaje: coincideCurp === false ? 'El RFC es válido, pero está asociado a otra CURP' : 'El RFC es válido ante el SAT',
      nombre: d.nombre,
      coincideCurp,
    };
  }

  private noDisponible(mensaje: string): ResultadoRfc {
    return { estado: 'no_disponible', mensaje };
  }
}
