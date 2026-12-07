import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Movimiento } from '../database/models/movimiento.model';
import { BitacoraMovimiento } from '../database/models/bitacora-movimiento.model';
import { MovimientosService } from '../movimientos/movimientos.service';
import { SafService } from '../saf/saf.service';

/** Estatus de envío a nómina: 0 = pendiente (nómina aún no lo toma), 1 = enviado (nómina lo confirmó). */
export type EstatusValidacion = 0 | 1;

export interface FilaValidacion {
  origen: 'movimiento' | 'baja';
  anio: number;
  noQna: number;
  /** Folio (movimientos) o id del concentrado de bajas. */
  clave: string;
  folio: string | null;
  tipoMov: string;
  tipo: string;
  rfc: string | null;
  curp: string | null;
  nombre: string;
  puesto: string | null;
  adscripcion: string | null;
  motivo: string | null;
  fecha: string;
  /** Documentación completa (S/N); solo aplica a los movimientos con folio. */
  documOk: string | null;
  estatus: EstatusValidacion;
  id: number | null;
  /** Altas enviadas: si ya se registró a la persona en saf. */
  saf: 'registrada' | 'pendiente' | 'error' | null;
  safError: string | null;
  /** Último motivo por el que nómina rechazó el movimiento (sigue pendiente). */
  estatusMotivo: string | null;
}

/**
 * Concentra, por quincena, los movimientos de la tabla movimientos (altas, promociones, transferencias,
 * licencias y bajas, todos con folio) con su estatus de envío a nómina.
 */
@Injectable()
export class ValidacionService {
  constructor(
    @InjectModel(BitacoraMovimiento) private readonly bitacora: typeof BitacoraMovimiento,
    private readonly movimientos: MovimientosService,
    private readonly saf: SafService,
  ) {}

  /** Estado del registro en saf: aplica a las altas y transferencias ya enviadas a nómina. */
  private safDe(m: Movimiento): FilaValidacion['saf'] {
    if (m.origen !== 'SISTEMA' || (m.tipoMov !== 'A' && m.tipoMov !== 'T') || m.estatus !== 1) return null;
    return m.safSincronizadoAt ? 'registrada' : m.safError ? 'error' : 'pendiente';
  }

  private estatusDe(m: Movimiento): EstatusValidacion {
    return m.estatus;
  }

  /** Convierte los movimientos en filas de validación. */
  private async unir(filasMov: Movimiento[], anioDe: (m: Movimiento) => number) {
    const enriquecidos = await this.movimientos.enriquecerFilas(filasMov);

    const deMovimientos: FilaValidacion[] = enriquecidos.map((m, i) => ({
      origen: 'movimiento',
      anio: anioDe(filasMov[i]),
      noQna: m.noQna,
      clave: m.folio,
      folio: m.folio,
      tipoMov: m.tipoMov,
      tipo: m.tipoMovNombre,
      rfc: m.rfc,
      curp: m.curp,
      nombre: m.nombre,
      puesto: m.puesto,
      adscripcion: m.adscripcion,
      motivo: m.subtipoMovNombre,
      fecha: m.fecMov,
      documOk: m.documOk,
      estatus: this.estatusDe(filasMov[i]),
      // Las bajas se pueden cancelar desde el concentrado: se necesita el id del movimiento.
      id: m.tipoMov === 'B' ? filasMov[i].id : null,
      saf: this.safDe(filasMov[i]),
      safError: filasMov[i].safError,
      estatusMotivo: filasMov[i].estatusMotivo,
    }));

    return deMovimientos;
  }

  private resumir(filas: FilaValidacion[]) {
    const resumen = { pendiente: 0, enviado: 0 };
    for (const f of filas) resumen[f.estatus === 1 ? 'enviado' : 'pendiente']++;
    return resumen;
  }

  async listar(anio: number, noQna: number) {
    const filasMov = await this.movimientos.filasDeQuincena(anio, noQna);
    const filas = (await this.unir(filasMov, () => anio)).sort(
      (a, b) => a.tipoMov.localeCompare(b.tipoMov) || a.nombre.localeCompare(b.nombre),
    );
    return { resumen: this.resumir(filas), filas };
  }

  /** Todo lo que aún no se envía a nómina, de cualquier quincena (más reciente primero). */
  async pendientes() {
    const filasMov = await this.movimientos.filasPendientes();
    // El año de un movimiento con folio son los dos últimos dígitos del folio.
    const filas = (await this.unir(filasMov, (m) => 2000 + Number(m.folio.slice(4, 6)))).sort(
      (a, b) => b.anio - a.anio || b.noQna - a.noQna || a.tipoMov.localeCompare(b.tipoMov) || a.nombre.localeCompare(b.nombre),
    );
    return { resumen: this.resumir(filas), filas };
  }

  // ------------------------------------------------------------ integración con nómina

  /** Movimientos pendientes por enviar: lo que el sistema de nómina consulta y toma. */
  pendientesParaNomina(limite?: number) {
    return this.movimientos.pendientesParaNomina(limite);
  }

  /**
   * Nómina confirma los folios que tomó: pasan a "enviado" y, ya confirmados, se aplican en saf las altas
   * (s_usuario, s_users y users_safs) y las transferencias (adscripción en s_usuario).
   */
  async confirmarDeNomina(folios: string[], sistema: string) {
    const envio = await this.movimientos.confirmarEnvio(folios, sistema);
    // saf es otra base: se aplica después de confirmar y, si falla, queda pendiente de reintento.
    return { ...envio, saf: await this.registrarAltasEnSaf(sistema) };
  }

  rechazarDeNomina(folio: string, motivo: string, sistema: string) {
    return this.movimientos.rechazarEnvio(folio, motivo, sistema);
  }

  /**
   * Aplica en saf lo de las altas y transferencias ya enviadas a nómina: las altas se registran (s_usuario,
   * s_users y users_safs) y las transferencias cambian la adscripción en s_usuario. Es repetible:
   * solo toma las que aún no están registradas, y una persona cuyo RFC ya existe en saf no se duplica.
   */
  async registrarAltasEnSaf(usuarioRfc: string) {
    const resultado = { registradas: 0, yaExistian: 0, transferidas: 0, errores: [] as { folio: string; mensaje: string }[] };
    for (const { mov, puesto } of await this.movimientos.altasPorRegistrarEnSaf()) {
      try {
        if (mov.tipoMov === 'T') {
          const r = await this.saf.aplicarTransferencia({
            curp: mov.curp, dependenciaId: mov.dependenciaId, direccionId: mov.direccionId, departamentoId: mov.departamentoId,
          });
          await this.movimientos.marcarSaf(mov.id, { usuarioId: r.idUsuario });
          await this.bitacora.create({
            tipoMov: 'T', movimientoId: mov.id, folio: mov.folio, accion: 'saf', anio: 2000 + Number(mov.folio.slice(4, 6)),
            noQna: mov.noQna, rfcPersonal: mov.curp.slice(0, 10), usuarioRfc,
            detalle: {
              resultado: 'transferida', s_usuario: r.idUsuario,
              anterior: { dependencia: mov.dependenciaAntId, direccion: mov.direccionAntId, departamento: mov.departamentoAntId },
              nueva: { dependencia: mov.dependenciaId, direccion: mov.direccionId, departamento: mov.departamentoId },
            },
          });
          resultado.transferidas++;
          continue;
        }
        if (!mov.rfc) throw new Error('El alta no tiene RFC');
        const r = await this.saf.registrarAlta({
          rfc: mov.rfc,
          curp: mov.curp,
          nombre: mov.nombre,
          primerApellido: mov.primerApellido,
          segundoApellido: mov.segundoApellido,
          dependenciaId: mov.dependenciaId,
          direccionId: mov.direccionId,
          departamentoId: mov.departamentoId,
          puesto,
          fechaIngreso: mov.fAlta ?? mov.fecMov,
        });
        await this.movimientos.marcarSaf(mov.id, { usuarioId: r.idUsuario });
        await this.bitacora.create(
          {
            tipoMov: 'A', movimientoId: mov.id, folio: mov.folio, accion: 'saf', anio: 2000 + Number(mov.folio.slice(4, 6)),
            noQna: mov.noQna, rfcPersonal: mov.rfc, usuarioRfc,
            detalle: { resultado: r.estado, s_usuario: r.idUsuario },
          },
        );
        if (r.estado === 'creado') resultado.registradas++;
        else resultado.yaExistian++;
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        await this.movimientos.marcarSaf(mov.id, { error: mensaje });
        resultado.errores.push({ folio: mov.folio, mensaje });
      }
    }
    return resultado;
  }

  /** Altas enviadas a nómina que aún no están registradas en saf (para ofrecer el reintento). */
  async pendientesSaf() {
    return { pendientes: (await this.movimientos.altasPorRegistrarEnSaf()).length };
  }
}
