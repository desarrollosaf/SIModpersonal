import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Op, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Movimiento } from '../database/models/movimiento.model';
import { MovimientosService } from '../movimientos/movimientos.service';
import { GuardarMovimientoDto } from '../movimientos/dto/guardar-movimiento.dto';

/** 0 = pendiente de enviar a nómina, 1 = enviada. */
export type EstatusBaja = 0 | 1;
import { LoteNomina } from '../database/models/lote-nomina.model';
import { MovimientoHistorico } from '../database/models/movimiento-historico.model';
import { BitacoraMovimiento } from '../database/models/bitacora-movimiento.model';
import { SubtipoMovimiento } from '../database/models/subtipo-movimiento.model';
import { SUsuario } from '../database/models/s-usuario.model';
import { TDependencia } from '../database/models/t-dependencia.model';
import { TDireccion } from '../database/models/t-direccion.model';
import { TDepartamento } from '../database/models/t-departamento.model';
import { fechaHoyMexico } from '../common/fecha-mexico.util';
import { CrearBajasDto } from './dto/bajas.dto';

/**
 * s_usuario guarda el nombre completo en Nombre como "PATERNO MATERNO NOMBRES". Si trae los apellidos en
 * A_Paterno / A_Materno se usan; si no, se separa por posición (apellidos compuestos se corrigen en pantalla).
 */
function partesNombre(u: SUsuario) {
  const completo = (u.Nombre ?? '').trim().replace(/\s+/g, ' ');
  const paterno = (u.A_Paterno && u.A_Paterno !== 'NULL' ? u.A_Paterno : '').trim();
  const materno = (u.A_Materno && u.A_Materno !== 'NULL' ? u.A_Materno : '').trim();
  if (paterno) {
    const apellidos = [paterno, materno].filter(Boolean).join(' ');
    const nombres = completo.startsWith(apellidos) ? completo.slice(apellidos.length).trim() : completo;
    return { nombres, primerApellido: paterno, segundoApellido: materno };
  }
  const p = completo.split(' ').filter(Boolean);
  if (p.length <= 1) return { nombres: '', primerApellido: p[0] ?? '', segundoApellido: '' };
  if (p.length === 2) return { nombres: p[1], primerApellido: p[0], segundoApellido: '' };
  return { nombres: p.slice(2).join(' '), primerApellido: p[0], segundoApellido: p[1] };
}

const nombreCompleto = (u: SUsuario) =>
  [u.Nombre, u.A_Paterno, u.A_Materno].filter((p) => p && p !== 'NULL').join(' ').trim();

@Injectable()
export class BajasService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(Movimiento) private readonly movs: typeof Movimiento,
    private readonly movimientosSvc: MovimientosService,
    @InjectModel(LoteNomina) private readonly lotes: typeof LoteNomina,
    @InjectModel(MovimientoHistorico) private readonly historico: typeof MovimientoHistorico,
    @InjectModel(BitacoraMovimiento) private readonly bitacora: typeof BitacoraMovimiento,
    @InjectModel(SubtipoMovimiento) private readonly subtipos: typeof SubtipoMovimiento,
    @InjectModel(SUsuario, 'external') private readonly personal: typeof SUsuario,
    @InjectModel(TDependencia, 'external') private readonly dependencias: typeof TDependencia,
    @InjectModel(TDireccion, 'external') private readonly direcciones: typeof TDireccion,
    @InjectModel(TDepartamento, 'external') private readonly departamentos: typeof TDepartamento,
  ) {}

  // ------------------------------------------------------------------ catálogos

  /** Motivos de baja (subtipos del tipo B). */
  motivos() {
    return this.subtipos.findAll({ where: { tipo: 'B' }, order: [['nombre', 'ASC']] });
  }

  // ------------------------------------------------------- selección de personal

  /** Personal activo de saf.s_usuario que todavía no tiene una baja capturada, validada o transmitida. */
  async buscarPersonal(q: string, dependencia?: number, limite = 30) {
    const t = (q ?? '').trim();
    if (t.length < 2 && !dependencia) return [];

    const where: Record<string | symbol, unknown> = { Estado: 1 };
    if (dependencia) where.id_Dependencia = dependencia;
    if (t.length >= 2) {
      const mayus = t.toUpperCase();
      where[Op.or] = [
        { N_Usuario: { [Op.like]: `${mayus}%` } },
        { curp: { [Op.like]: `${mayus}%` } },
        { Nombre: { [Op.like]: `%${t}%` } },
        { A_Paterno: { [Op.like]: `%${t}%` } },
        { A_Materno: { [Op.like]: `%${t}%` } },
      ];
    }
    const filas = await this.personal.findAll({
      where,
      order: [['Nombre', 'ASC']],
      limit: limite * 2,
    });
    if (!filas.length) return [];

    const ocupados = await this.movs.findAll({
      attributes: ['rfc'],
      where: { tipoMov: 'B', rfc: { [Op.in]: filas.map((f) => f.N_Usuario) } },
    });
    const bloqueados = new Set(ocupados.map((o) => o.rfc));
    const disponibles = filas.filter((f) => !bloqueados.has(f.N_Usuario)).slice(0, limite);

    const nombres = await this.nombresAdscripcion(disponibles);
    return disponibles.map((f) => ({
      id: f.id_Usuario,
      rfc: f.N_Usuario,
      curp: f.curp,
      nombre: nombreCompleto(f),
      ...partesNombre(f),
      puesto: f.Puesto,
      dependenciaId: f.id_Dependencia,
      direccionId: f.id_Direccion,
      departamentoId: f.id_Departamento,
      adscripcion: nombres(f.id_Dependencia, f.id_Direccion, f.id_Departamento),
    }));
  }

  // ------------------------------------------------------------------- captura

  /**
   * Cada baja es un movimiento más de la tabla movimientos: recibe su folio único de la misma serie que
   * las altas, promociones, transferencias y licencias, y ahí queda el historial de la persona.
   */
  async crear(dto: CrearBajasDto, usuarioRfc: string) {
    const motivo = await this.subtipos.findOne({ where: { tipo: 'B', clave: dto.subtipo } });
    if (!motivo) throw new BadRequestException('Motivo de baja inexistente');

    const ids = [...new Set(dto.personal)];
    const personas = await this.personal.findAll({ where: { id_Usuario: { [Op.in]: ids }, Estado: 1 } });
    if (personas.length !== ids.length) {
      throw new BadRequestException('Alguna de las personas seleccionadas no existe o ya no está activa');
    }
    const sinCurp = personas.filter((p) => !p.curp || p.curp.length < 18);
    if (sinCurp.length) {
      throw new BadRequestException(`No tienen CURP completa en la plantilla: ${sinCurp.map((p) => nombreCompleto(p)).join(', ')}`);
    }
    const yaEnBaja = await this.movs.findAll({ where: { tipoMov: 'B', rfc: { [Op.in]: personas.map((p) => p.N_Usuario) } } });
    if (yaEnBaja.length) {
      throw new ConflictException(`Ya tienen una baja registrada: ${yaEnBaja.map((b) => `${b.nombre} (${b.rfc})`).join(', ')}`);
    }

    let creadas = 0;
    for (const p of personas) {
      const partes = partesNombre(p);
      const mov = await this.movimientosSvc.crear(
        {
          fecMov: dto.fechaBaja,
          noQna: dto.noQna,
          tipoMov: 'B',
          subtipoMov: dto.subtipo,
          curp: p.curp,
          rfc: p.N_Usuario,
          nombres: partes.nombres,
          primerApellido: partes.primerApellido,
          segundoApellido: partes.segundoApellido || undefined,
          dependenciaId: p.id_Dependencia ?? undefined,
          direccionId: p.id_Direccion ?? undefined,
          departamentoId: p.id_Departamento ?? undefined,
          tipoNomina: 'P',
          fTerm: dto.fechaBaja,
          obs: dto.observaciones?.trim() || undefined,
          // La baja se captura con su documentación completa: queda lista para validar.
          documOk: 'S',
          percepciones: [],
        } as unknown as GuardarMovimientoDto,
        usuarioRfc,
      );
      creadas++;
      await this.bitacora.create({
        tipoMov: 'B', movimientoId: mov.id, folio: mov.folio, accion: 'captura', estatusNuevo: 'capturada', anio: 2000 + Number(mov.folio.slice(4, 6)),
        noQna: dto.noQna, rfcPersonal: p.N_Usuario, usuarioRfc,
        detalle: { folio: mov.folio, subtipo: dto.subtipo, fechaBaja: dto.fechaBaja, nombre: mov.nombre },
      });
    }
    return { creadas };
  }

  // ----------------------------------------------------------------- concentrado

  private estatusDe(m: Movimiento): EstatusBaja {
    return m.estatus;
  }

  private async porQuincena(anio: number, noQna: number) {
    const aa = String(anio).slice(2);
    return this.movs.findAll({
      where: { tipoMov: 'B', noQna, [Op.and]: [this.sequelize.where(this.sequelize.fn('substr', this.sequelize.col('folio'), 5, 2), aa)] },
      order: [['nombre', 'ASC']],
    });
  }

  async listar(anio: number, noQna: number, estatus?: string) {
    const todas = await this.porQuincena(anio, noQna);
    const filas = estatus === undefined || estatus === '' ? todas : todas.filter((m) => this.estatusDe(m) === Number(estatus));
    const resumen = { pendiente: 0, enviado: 0 };
    for (const f of filas) resumen[this.estatusDe(f) === 1 ? 'enviado' : 'pendiente']++;
    return { resumen, bajas: await this.conDescripciones(filas) };
  }

  /** Bajas de cualquier quincena que todavía no se envían a nómina (capturadas o validadas). */
  async pendientes() {
    const filas = await this.movs.findAll({
      where: { tipoMov: 'B', estatus: 0 },
      order: [['folio', 'DESC'], ['nombre', 'ASC']],
    });
    return this.conDescripciones(filas);
  }

  /** Bajas en la forma que usa el concentrado de la pantalla (ahora salen de movimientos, con su folio). */
  private async conDescripciones(filas: Movimiento[]) {
    const nombres = await this.nombresAdscripcion(
      filas.map((f) => ({ id_Dependencia: f.dependenciaId, id_Direccion: f.direccionId, id_Departamento: f.departamentoId })),
    );
    const motivos = new Map((await this.motivos()).map((m) => [m.clave, m.nombre]));
    return filas.map((m) => ({
      id: m.id,
      folio: m.folio,
      anio: 2000 + Number(m.folio.slice(4, 6)),
      noQna: m.noQna,
      rfc: m.rfc ?? '',
      curp: m.curp,
      nombre: m.nombre,
      puesto: m.puestoNombre,
      dependenciaId: m.dependenciaId,
      direccionId: m.direccionId,
      departamentoId: m.departamentoId,
      subtipo: m.subtipoMov,
      fechaBaja: m.fTerm ?? m.fecMov,
      observaciones: m.obs,
      estatus: this.estatusDe(m),
      motivo: motivos.get(m.subtipoMov) ?? m.subtipoMov,
      adscripcion: nombres(m.dependenciaId, m.direccionId, m.departamentoId),
    }));
  }

  /** Quincenas que tienen bajas (más recientes primero), con el conteo por estatus. Para saltar a la que tiene pendientes. */
  async quincenas() {
    const filas = await this.movs.findAll({ where: { tipoMov: 'B' }, attributes: ['folio', 'noQna', 'estatus'] });
    const mapa = new Map<string, { anio: number; noQna: number; pendiente: number; enviado: number }>();
    for (const m of filas) {
      const anio = 2000 + Number(m.folio.slice(4, 6));
      const k = `${anio}-${m.noQna}`;
      const q = mapa.get(k) ?? { anio, noQna: m.noQna, pendiente: 0, enviado: 0 };
      q[this.estatusDe(m) === 1 ? 'enviado' : 'pendiente']++;
      mapa.set(k, q);
    }
    return [...mapa.values()].sort((a, b) => b.anio - a.anio || b.noQna - a.noQna).slice(0, 24);
  }

  /** Cancelar una baja la elimina (como cualquier movimiento no transmitido); queda en la bitácora. */
  async cancelar(id: number, usuarioRfc: string) {
    const baja = await this.movs.findOne({ where: { id, tipoMov: 'B' } });
    if (!baja) throw new NotFoundException('Baja inexistente');
    if (baja.estatus === 1) throw new ConflictException('Una baja ya enviada a nómina no se puede cancelar');
    const anterior = this.estatusDe(baja);
    await this.movimientosSvc.eliminar(baja.folio, usuarioRfc);
    await this.bitacora.create({
      tipoMov: 'B', folio: baja.folio, accion: 'cancelacion', estatusAnterior: String(anterior), estatusNuevo: 'cancelada',
      anio: 2000 + Number(baja.folio.slice(4, 6)), noQna: baja.noQna, rfcPersonal: baja.rfc, usuarioRfc,
      detalle: { folio: baja.folio },
    });
    return { ok: true };
  }

  // ------------------------------------------------------ bitácora e histórico

  async consultarBitacora(f: { anio?: number; noQna?: number; rfc?: string; accion?: string; pagina?: number; limite?: number }) {
    const limite = Math.min(f.limite ?? 50, 200);
    const where = {
      ...(f.anio ? { anio: f.anio } : {}),
      ...(f.noQna ? { noQna: f.noQna } : {}),
      ...(f.rfc ? { rfcPersonal: f.rfc.trim().toUpperCase() } : {}),
      ...(f.accion ? { accion: f.accion } : {}),
    };
    const { rows, count } = await this.bitacora.findAndCountAll({
      where, order: [['id', 'DESC']], limit: limite, offset: ((f.pagina ?? 1) - 1) * limite,
    });
    return { total: count, registros: rows };
  }

  async consultarHistorico(f: { anio?: number; noQna?: number; rfc?: string; pagina?: number; limite?: number }) {
    const limite = Math.min(f.limite ?? 50, 200);
    const where = {
      ...(f.anio ? { anio: f.anio } : {}),
      ...(f.noQna ? { noQna: f.noQna } : {}),
      ...(f.rfc ? { rfc: f.rfc.trim().toUpperCase() } : {}),
    };
    const { rows, count } = await this.historico.findAndCountAll({
      where, order: [['id', 'DESC']], limit: limite, offset: ((f.pagina ?? 1) - 1) * limite,
    });
    const nombres = await this.nombresAdscripcion(
      rows.map((r) => ({ id_Dependencia: r.dependenciaId, id_Direccion: r.direccionId, id_Departamento: r.departamentoId })),
    );
    // Nombre del subtipo según el tipo de movimiento (NUE de altas, REN de bajas, etc.).
    const subtipos = new Map((await this.subtipos.findAll()).map((s) => [`${s.tipo}${s.clave}`, s.nombre]));
    return {
      total: count,
      registros: rows.map((r) => ({
        ...r.get({ plain: true }),
        motivo: subtipos.get(`${r.tipoMov}${r.subtipo}`) ?? r.subtipo,
        adscripcion: nombres(r.dependenciaId, r.direccionId, r.departamentoId),
      })),
    };
  }

  // -------------------------------------------------------------------- apoyo

  /** Devuelve una función que arma "Dependencia / Dirección / Departamento" a partir de sus ids. */
  private async nombresAdscripcion(
    filas: { id_Dependencia?: number | null; id_Direccion?: number | null; id_Departamento?: number | null }[],
  ) {
    const ids = (campo: 'id_Dependencia' | 'id_Direccion' | 'id_Departamento') => [
      ...new Set(filas.map((f) => f[campo]).filter((v): v is number => v != null)),
    ];
    const [deps, dirs, deptos] = await Promise.all([
      this.dependencias.findAll({ where: { id_Dependencia: { [Op.in]: ids('id_Dependencia') } } }),
      this.direcciones.findAll({ where: { id_Direccion: { [Op.in]: ids('id_Direccion') } } }),
      this.departamentos.findAll({ where: { id_Departamento: { [Op.in]: ids('id_Departamento') } } }),
    ]);
    const dep = new Map(deps.map((d) => [d.id_Dependencia, d.Nombre]));
    const dir = new Map(dirs.map((d) => [d.id_Direccion, d.nombre_completo || d.Nombre]));
    const depto = new Map(deptos.map((d) => [d.id_Departamento, `${d.c_presup} - ${d.nombre_completo || d.Nombre}`]));
    return (a?: number | null, b?: number | null, c?: number | null) =>
      [a != null ? dep.get(a) : null, b != null ? dir.get(b) : null, c != null ? depto.get(c) : null]
        .filter(Boolean)
        .join(' / ');
  }
}
