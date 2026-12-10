import { datosDeCurp, errorDeCurp } from '../common/curp.util';
import { partesNombre } from '../common/nombre.util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import {
  Op,
  FindOptions,
  QueryTypes,
  Sequelize,
  Transaction,
  WhereOptions,
  col,
  fn,
  where as sqlWhere,
} from 'sequelize';
import * as XLSX from 'xlsx';
import { Movimiento } from '../database/models/movimiento.model';
import { MovimientoPercepcion } from '../database/models/movimiento-percepcion.model';
import { MovimientoBitacora } from '../database/models/movimiento-bitacora.model';
import { LoteNomina } from '../database/models/lote-nomina.model';
import { MovimientoHistorico } from '../database/models/movimiento-historico.model';
import { BitacoraMovimiento } from '../database/models/bitacora-movimiento.model';
import { SUsuario } from '../database/models/s-usuario.model';
import { TDependencia } from '../database/models/t-dependencia.model';
import { TDireccion } from '../database/models/t-direccion.model';
import { TDepartamento } from '../database/models/t-departamento.model';
import { CatPuesto } from '../database/models/cat-puesto.model';
import { CatAdscripcion } from '../database/models/cat-adscripcion.model';
import { CatPercepcion } from '../database/models/cat-percepcion.model';
import { SubtipoMovimiento } from '../database/models/subtipo-movimiento.model';
import { TipoMovimiento } from '../database/models/tipo-movimiento.model';
import { EmpleadosService } from '../empleados/empleados.service';
import { SafService } from '../saf/saf.service';
import {
  CVE_COMPENSACION,
  CVE_GRATIFICACION,
  CVE_SUELDO,
  CVE_SUELDO_COMPACTADO,
  FACTOR_TABULADOR,
  FORMAS_CONTRATACION,
  HORARIOS,
  MAX_PERCEPCIONES,
  TIPOS_NOMINA,
} from '../common/dominio';
import { fechaHoyMexico } from '../common/fecha-mexico.util';
import { GuardarMovimientoDto } from './dto/guardar-movimiento.dto';
import { FiltroMovimientosDto } from './dto/filtro-movimientos.dto';

/** Tipos que se eligen de la plantilla activa (saf.s_usuario): promoción, transferencia y licencia. */
const PLANTILLA_ACTIVA = ['P', 'T', 'L', 'B'];

const redondear = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class MovimientosService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(Movimiento) private readonly movimientos: typeof Movimiento,
    @InjectModel(MovimientoPercepcion)
    private readonly percepciones: typeof MovimientoPercepcion,
    @InjectModel(MovimientoBitacora)
    private readonly bitacora: typeof MovimientoBitacora,
    @InjectModel(MovimientoHistorico) private readonly historico: typeof MovimientoHistorico,
    @InjectModel(BitacoraMovimiento) private readonly bitacoraGeneral: typeof BitacoraMovimiento,
    @InjectModel(SUsuario, 'external') private readonly plantilla: typeof SUsuario,
    @InjectModel(CatAdscripcion) private readonly adscripcionesAnt: typeof CatAdscripcion,
    @InjectModel(TDependencia, 'external')
    private readonly dependencias: typeof TDependencia,
    @InjectModel(TDireccion, 'external')
    private readonly direcciones: typeof TDireccion,
    @InjectModel(TDepartamento, 'external')
    private readonly departamentos: typeof TDepartamento,
    @InjectModel(CatPuesto) private readonly puestos: typeof CatPuesto,
    @InjectModel(LoteNomina) private readonly lotes: typeof LoteNomina,
    @InjectModel(CatPercepcion)
    private readonly catPercepciones: typeof CatPercepcion,
    @InjectModel(SubtipoMovimiento)
    private readonly subtipos: typeof SubtipoMovimiento,
    @InjectModel(TipoMovimiento) private readonly tipos: typeof TipoMovimiento,
    private readonly empleados: EmpleadosService,
    private readonly saf: SafService,
  ) {}

  // ------------------------------------------------------------------ folios

  /** Siguiente folio "NNNNAA" del año indicado (por default el actual). */
  async siguienteFolio(anio?: string): Promise<{ folio: string }> {
    const aa = anio ?? fechaHoyMexico().slice(2, 4);
    const [fila] = await this.sequelize.query<{ max: string | null }>(
      `SELECT MAX(substr(folio, 1, 4)) AS max FROM movimientos WHERE substr(folio, 5, 2) = :aa`,
      { replacements: { aa }, type: QueryTypes.SELECT },
    );
    const siguiente = (fila?.max ? parseInt(fila.max, 10) : 0) + 1;
    if (siguiente > 9999)
      throw new ConflictException('Se agotaron los folios del año');
    return { folio: `${String(siguiente).padStart(4, '0')}${aa}` };
  }

  // ----------------------------------------------------------------- consulta

  private construirWhere(f: FiltroMovimientosDto): WhereOptions {
    const aa = f.anio ?? fechaHoyMexico().slice(2, 4);
    const condiciones: WhereOptions[] = aa === 'todos' ? [] : [{ anio: 2000 + Number(aa) }];
    if (f.qnaInicial) condiciones.push({ noQna: { [Op.gte]: f.qnaInicial } });
    if (f.qnaFinal) condiciones.push({ noQna: { [Op.lte]: f.qnaFinal } });
    if (f.tipoMov) condiciones.push({ tipoMov: f.tipoMov });
    if (f.nomina)
      condiciones.push({
        tipoNomina: { [Op.in]: f.nomina === 'HONORARIOS' ? ['H'] : ['D', 'P'] },
      });
    const q = f.q?.trim();
    if (q) {
      const t = q.toUpperCase();
      condiciones.push({
        [Op.or]: [
          { folio: { [Op.like]: `${t}%` } },
          { nombre: { [Op.like]: `%${q}%` } },
          { curp: { [Op.like]: `${t}%` } },
          { rfc: { [Op.like]: `${t}%` } },
        ],
      });
    }
    return { [Op.and]: condiciones };
  }

  async listar(f: FiltroMovimientosDto) {
    const page = f.page ?? 1;
    const limit = f.limit ?? 25;

    const { rows, count } = await this.movimientos.findAndCountAll({
      where: this.construirWhere(f),
      order: [
        ['fecMov', 'DESC'],
        ['folio', 'DESC'],
      ],
      limit,
      offset: (page - 1) * limit,
    });
    return { total: count, page, limit, datos: await this.enriquecer(rows) };
  }

  /** El folio es único; la llave primaria es el id numérico. */
  private porFolio(folio: string, opciones: Omit<FindOptions<Movimiento>, 'where'> = {}) {
    return this.movimientos.findOne({ where: { folio }, ...opciones });
  }

  async obtener(folio: string) {
    const mov = await this.porFolio(folio, {
      include: [
        {
          model: MovimientoPercepcion,
          separate: true,
          order: [['orden', 'ASC']],
        },
      ],
    });
    if (!mov) throw new NotFoundException('Folio inexistente');
    const [detalle] = await this.enriquecer([mov]);
    const lineas = (mov.percepciones ?? []).map((p) => ({
      cve: p.cve,
      importe: Number(p.importe),
    }));
    return {
      ...detalle,
      percepciones: await this.empleados.conDescripcion(lineas, mov.tipoNomina),
      totalPercepciones: redondear(lineas.reduce((s, l) => s + l.importe, 0)),
      percepcionesAnteriores:
        mov.tipoMov === 'P' || mov.tipoMov === 'T'
          ? await this.empleados.percepcionesAnteriores(mov.curp)
          : null,
    };
  }

  /** La dependencia debe existir y la dirección / departamento deben pertenecer a la selección superior. */
  private async validarAdscripcion(dto: GuardarMovimientoDto) {
    const dependencia = await this.dependencias.findByPk(dto.dependenciaId);
    if (!dependencia) throw new BadRequestException('Dependencia inexistente');

    if (dto.direccionId != null) {
      const direccion = await this.direcciones.findByPk(dto.direccionId);
      if (!direccion || direccion.id_Dependencia !== dto.dependenciaId)
        throw new BadRequestException('La dirección no pertenece a la dependencia');
    }
    if (dto.departamentoId != null) {
      if (dto.direccionId == null)
        throw new BadRequestException('Selecciona la dirección del departamento');
      const departamento = await this.departamentos.findByPk(dto.departamentoId);
      if (!departamento || departamento.id_Direccion !== dto.direccionId)
        throw new BadRequestException('El departamento no pertenece a la dirección');
    }
  }

  /**
   * Rescata los datos del puesto actual de una persona (puesto, nivel, rango, forma de contratación y nómina).
   * Se busca, campo por campo y en este orden: en nómina (empleados), en su último movimiento capturado y, solo
   * para el puesto, en la plantilla de saf (s_usuario.Puesto, que es texto: sin nivel, rango ni contratación).
   */
  async datosPuesto(curp: string) {
    const c10 = curp.trim().toUpperCase().slice(0, 10);
    const vacio = {
      puestoClave: null, puesto: null, nivel: null, rango: null, tipCon: null, tipoNomina: null, origen: null as string | null,
      horario: null, hMat: null, hVes: null, tarj: null, ctaBan: null,
      percepciones: [] as { cve: number; importe: number }[],
    };
    if (c10.length < 10) return vacio;

    const [emp, ultimo, persona, horarioNomina, ultimoHorario] = await Promise.all([
      this.empleados.buscarPorCurp(curp),
      this.movimientos.findOne({
        where: { [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), c10), { puestoId: { [Op.ne]: null } }] },
        order: [['id', 'DESC']],
      }),
      this.plantilla.findOne({ where: { Estado: 1, [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), c10)] } }),
      this.empleados.horarioPorCurp(curp),
      // Último movimiento que tenga horario o cuenta capturados (no siempre es el mismo que trae el puesto).
      this.movimientos.findOne({
        where: {
          [Op.and]: [
            sqlWhere(fn('substr', col('curp'), 1, 10), c10),
            { [Op.or]: [{ horario: { [Op.ne]: null } }, { ctaBan: { [Op.ne]: null } }, { hMat: { [Op.ne]: null } }, { tarj: { [Op.ne]: null } }] },
          ],
        },
        order: [['id', 'DESC']],
      }),
    ]);

    const puestoId = emp?.puestoId ?? ultimo?.puestoId ?? null;
    let puesto = puestoId ? await this.puestos.findByPk(puestoId) : null;
    let origen: string | null = puesto ? (emp?.puestoId ? 'nómina' : 'último movimiento') : null;
    let nombrePlantilla: string | null = null;

    if (!puesto && persona?.Puesto) {
      // Solo hay el nombre del puesto: si existe con un único nivel se toma completo; si tiene varios, solo el nombre.
      const quitar = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toUpperCase();
      const todos = await this.puestos.findAll({ where: { activo: true } });
      const coincidencias = todos.filter((p) => quitar(p.descripcion) === quitar(persona.Puesto));
      if (coincidencias.length === 1) puesto = coincidencias[0];
      else if (coincidencias.length > 1) nombrePlantilla = coincidencias[0].descripcion;
      if (coincidencias.length) origen = 'plantilla (solo el puesto)';
    }

    // Percepciones registradas: las vigentes en nómina o, si no hay, las del último movimiento que las capturó.
    let percepciones: { cve: number; importe: number }[] = emp ? await this.empleados.percepcionesVigentes(curp) : [];
    if (!percepciones.length) {
      const previos = await this.movimientos.findAll({
        where: { [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), c10), { tipoMov: { [Op.in]: ['A', 'P'] } }] },
        order: [['id', 'DESC']],
        limit: 10,
      });
      for (const mv of previos) {
        const filas = await this.percepciones.findAll({ where: { movimientoId: mv.id }, order: [['orden', 'ASC']] });
        if (filas.length) {
          percepciones = filas.map((f) => ({ cve: f.cve, importe: Number(f.importe) }));
          break;
        }
      }
    }

    const tipoNomina = emp?.tipoNomina ?? ultimo?.tipoNomina ?? null;
    return {
      puestoClave: puesto?.clave ?? null,
      puesto: puesto?.descripcion ?? nombrePlantilla,
      nivel: puesto?.nivel ?? null,
      rango: emp?.rango ?? ultimo?.rango ?? null,
      tipCon: ultimo?.tipCon ?? null,
      tipoNomina: tipoNomina === 'D' ? 'P' : tipoNomina,
      origen,
      // Horario y banco: primero lo de nómina; si no hay, lo último que se capturó en un movimiento.
      horario: ultimoHorario?.horario ?? null,
      hMat: horarioNomina?.hMat ?? ultimoHorario?.hMat ?? null,
      hVes: horarioNomina?.hVes ?? ultimoHorario?.hVes ?? null,
      tarj: horarioNomina?.tarj ?? ultimoHorario?.tarj ?? null,
      ctaBan: emp?.ctaBan ?? ultimoHorario?.ctaBan ?? null,
      percepciones,
    };
  }

  // ------------------------------------------------- consulta de personas (saf.s_usuario)

  /**
   * Personas de saf, activas o no: s_usuario y la tabla alterna s_usuario_historicos.
   * Cada palabra buscada debe aparecer en el nombre, la CURP o el RFC.
   */
  async listarPersonas(q?: string, pagina = 1, limite = 25) {
    const porPagina = Math.min(Math.max(limite || 25, 1), 200);
    const actual = Math.max(pagina || 1, 1);
    const palabras = (q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 8);
    // Las columnas de texto de saf pueden venir con collations distintas (p. ej. utf8_bin y
    // utf8mb4_unicode_ci según cómo se creó cada base): se unifican a utf8mb4 para que concat_ws,
    // LIKE y el UNION no fallen con "Illegal mix of collations".
    const u8 = (c: string) => `CONVERT(${c} USING utf8mb4)`;
    const filtro = palabras
      .map(
        (_, i) =>
          ` AND concat_ws(' ', ${u8('A_Paterno')}, ${u8('A_Materno')}, ${u8('Nombre')}, ${u8('curp')}, ${u8('N_Usuario')}) LIKE :p${i}`,
      )
      .join('');
    const columnas = `${u8('N_Usuario')} AS N_Usuario, id_Dependencia, id_Direccion, id_Departamento, ${u8('Nombre')} AS Nombre, ${u8('A_Paterno')} AS A_Paterno, ${u8('A_Materno')} AS A_Materno, ${u8('curp')} AS curp, ${u8('Puesto')} AS Puesto, Estado`;
    // Las dos tablas numeran por separado: las personas de la alterna llevan el id en negativo.
    // s_usuario marca los registros borrados con deleted_at. Quien ya está en s_usuario no se repite.
    const union = `
      SELECT id_Usuario, ${columnas} FROM s_usuario WHERE deleted_at IS NULL${filtro}
      UNION ALL
      SELECT -CAST(id_Usuario AS SIGNED), ${columnas} FROM s_usuario_historicos h
      WHERE h.deleted_at IS NULL${filtro}
        AND NOT EXISTS (SELECT 1 FROM s_usuario u WHERE ${u8('u.N_Usuario')} = ${u8('h.N_Usuario')} AND u.deleted_at IS NULL)`;
    const replacements = {
      ...Object.fromEntries(palabras.map((p, i) => [`p${i}`, `%${p}%`])),
      limite: porPagina,
      desde: (actual - 1) * porPagina,
    };
    const saf = this.plantilla.sequelize!;
    const [filas, [{ total }]] = await Promise.all([
      saf.query(
        `SELECT * FROM (${union}) personas
         ORDER BY concat_ws(' ', nullif(A_Paterno, ''), nullif(A_Materno, ''), Nombre), id_Usuario
         LIMIT :limite OFFSET :desde`,
        { replacements, type: QueryTypes.SELECT },
      ),
      saf.query<{ total: number }>(`SELECT COUNT(*) AS total FROM (${union}) personas`, { replacements, type: QueryTypes.SELECT }),
    ]);
    return { total: Number(total), datos: await this.describirPersonas(filas as unknown as SUsuario[]) };
  }

  /** Persona de la tabla alterna, con su id en negativo como en la lista. */
  private async personaHistorica(id: number): Promise<SUsuario | null> {
    const [fila] = await this.plantilla.sequelize!.query('SELECT * FROM s_usuario_historicos WHERE id_Usuario = :id', {
      replacements: { id: -id },
      type: QueryTypes.SELECT,
    });
    return fila ? ({ ...fila, id_Usuario: id } as unknown as SUsuario) : null;
  }

  /** Una persona de saf y sus movimientos (por CURP o RFC), del más reciente al más antiguo. */
  async movimientosDePersona(id: number) {
    const u = id < 0 ? await this.personaHistorica(id) : await this.plantilla.findByPk(id);
    if (!u) throw new NotFoundException('Persona inexistente');
    const c10 = (u.curp ?? '').trim().slice(0, 10);
    const rfc = (u.N_Usuario ?? '').trim().slice(0, 10);
    const condiciones: WhereOptions[] = [];
    if (c10.length === 10) condiciones.push({ curp: { [Op.like]: `${c10}%` } });
    if (rfc.length === 10) condiciones.push({ rfc });
    const filas = condiciones.length
      ? await this.movimientos.findAll({ where: { [Op.or]: condiciones }, order: [['fecMov', 'DESC'], ['id', 'DESC']] })
      : [];
    const [persona] = await this.describirPersonas([u]);
    return { persona, movimientos: await this.enriquecer(filas) };
  }

  private async describirPersonas(filas: SUsuario[]) {
    const ids = (campo: 'id_Dependencia' | 'id_Direccion' | 'id_Departamento') =>
      [...new Set(filas.map((f) => f[campo]).filter((v): v is number => v != null))];
    const [deps, dirs, deptos] = await Promise.all([
      this.dependencias.findAll({ where: { id_Dependencia: { [Op.in]: ids('id_Dependencia') } } }),
      this.direcciones.findAll({ where: { id_Direccion: { [Op.in]: ids('id_Direccion') } } }),
      this.departamentos.findAll({ where: { id_Departamento: { [Op.in]: ids('id_Departamento') } } }),
    ]);
    const dep = new Map(deps.map((d) => [d.id_Dependencia, d.Nombre]));
    const dir = new Map(dirs.map((d) => [d.id_Direccion, d.nombre_completo || d.Nombre]));
    const depto = new Map(deptos.map((d) => [d.id_Departamento, d.nombre_completo || d.Nombre]));
    return filas.map((u) => {
      const n = partesNombre(u);
      return {
        id: u.id_Usuario,
        ...n,
        activo: Number(u.Estado) === 1,
        nombre: [n.primerApellido, n.segundoApellido, n.nombres].filter(Boolean).join(' '),
        curp: u.curp ?? '',
        rfc: u.N_Usuario ?? '',
        puesto: u.Puesto ?? '',
        dependencia: dep.get(u.id_Dependencia as number) ?? '',
        direccion: dir.get(u.id_Direccion as number) ?? '',
        departamento: depto.get(u.id_Departamento as number) ?? '',
      };
    });
  }

  /** Agrega descripciones de adscripción, puesto, tipo y subtipo para mostrar en pantalla. */
  private async enriquecer(rows: Movimiento[]) {
    const ids = (campo: 'dependenciaId' | 'direccionId' | 'departamentoId') => {
      const ant = ({ dependenciaId: 'dependenciaAntId', direccionId: 'direccionAntId', departamentoId: 'departamentoAntId' } as const)[campo];
      return [...new Set(rows.flatMap((r) => [r[campo], r[ant]]).filter((v): v is number => v != null))];
    };
    const [deps, dirs, deptos, pues, tipos, subs, adsAnteriores] = await Promise.all([
      this.dependencias.findAll({ where: { id_Dependencia: { [Op.in]: ids('dependenciaId') } } }),
      this.direcciones.findAll({ where: { id_Direccion: { [Op.in]: ids('direccionId') } } }),
      this.departamentos.findAll({ where: { id_Departamento: { [Op.in]: ids('departamentoId') } } }),
      this.puestos.findAll({
        where: { id: { [Op.in]: [...new Set(rows.map((r) => r.puestoId).filter((c): c is number => !!c))] } },
      }),
      this.tipos.findAll(),
      this.subtipos.findAll(),
      this.adscripcionesAnt.findAll(),
    ]);
    const depPor = new Map(deps.map((d) => [d.id_Dependencia, d.Nombre]));
    const dirPor = new Map(dirs.map((d) => [d.id_Direccion, d.nombre_completo || d.Nombre]));
    const deptoPor = new Map(
      deptos.map((d) => [d.id_Departamento, `${d.c_presup} - ${d.nombre_completo || d.Nombre}`]),
    );
    const pPor = new Map(pues.map((p) => [p.id, p]));
    const tPor = new Map(tipos.map((t) => [t.clave, t.nombre]));
    const sPor = new Map(subs.map((s) => [`${s.tipo}${s.clave}`, s.nombre]));
    // Claves del catálogo anterior de adscripciones: solo para lo que no tiene equivalente en saf.
    const adsPor = new Map(adsAnteriores.map((a) => [a.id, `${a.id} - ${a.descripcion}`]));
    return rows.map((r) => {
      const plano = r.get({ plain: true }) as Movimiento;
      const dependencia = r.dependenciaId != null ? (depPor.get(r.dependenciaId) ?? null) : null;
      const direccion = r.direccionId != null ? (dirPor.get(r.direccionId) ?? null) : null;
      const departamento =
        r.departamentoId != null
          ? (deptoPor.get(r.departamentoId) ?? null)
          : r.dependenciaId == null && r.direccionId == null
            ? (adsPor.get(Number(r.adsAct)) ?? null)
            : null;
      const dependenciaAnt = r.dependenciaAntId != null ? (depPor.get(r.dependenciaAntId) ?? null) : null;
      const direccionAnt = r.direccionAntId != null ? (dirPor.get(r.direccionAntId) ?? null) : null;
      const departamentoAnt =
        r.departamentoAntId != null
          ? (deptoPor.get(r.departamentoAntId) ?? null)
          : r.dependenciaAntId == null && r.direccionAntId == null
            ? (adsPor.get(Number(r.adsAnt)) ?? null)
            : null;
      return {
        ...plano,
        tipMov: `${r.tipoMov}${r.subtipoMov}`,
        tipoMovNombre: tPor.get(r.tipoMov) ?? r.tipoMov,
        subtipoMovNombre:
          sPor.get(`${r.tipoMov}${r.subtipoMov}`) ?? r.subtipoMov,
        dependencia,
        direccion,
        departamento,
        dependenciaAnt,
        direccionAnt,
        departamentoAnt,
        adscripcion: [dependencia, direccion, departamento].filter(Boolean).join(' / ') || null,
        // La relación es por id; el código del puesto se entrega para la pantalla.
        puestoClave: r.puestoId != null ? (pPor.get(r.puestoId)?.clave ?? null) : r.puestoClaveOrigen,
        puesto: pPor.get(r.puestoId ?? 0)?.descripcion ?? r.puestoNombre ?? r.puestoClaveOrigen ?? null,
        nivel: pPor.get(r.puestoId ?? 0)?.nivel ?? null,
        transmitido: r.estatus === 1,
      };
    });
  }

  // --------------------------------------------------------------- escritura

  async crear(dto: GuardarMovimientoDto, rfcUsuario: string) {
    const anioMov = dto.fecMov.slice(2, 4);
    if (dto.folio && dto.folio.slice(4, 6) !== anioMov) {
      throw new BadRequestException(
        `El folio ${dto.folio} termina en ${dto.folio.slice(4, 6)}, pero la fecha del movimiento es del año ${anioMov}. Los dos últimos dígitos del folio son el año.`,
      );
    }
    const folio = dto.folio ?? (await this.siguienteFolio(anioMov)).folio;
    if (await this.porFolio(folio))
      throw new ConflictException(`El folio ${folio} ya existe`);
    const datos = await this.validarYNormalizar(dto);

    await this.sequelize.transaction(async (transaction) => {
      const creado = await this.movimientos.create(
        {
          ...datos.campos,
          folio,
          creadoPor: rfcUsuario,
          actualizadoPor: rfcUsuario,
        },
        { transaction },
      );
      await this.percepciones.bulkCreate(
        datos.percepciones.map((p, i) => ({
          movimientoId: creado.id,
          orden: i + 1,
          cve: p.cve,
          importe: p.importe,
        })),
        { transaction },
      );
      await this.bitacora.create(
        {
          movimientoId: creado.id,
          folio,
          accion: 'CREAR',
          usuarioRfc: rfcUsuario,
          datos: { ...dto, folio },
        },
        { transaction },
      );
    });
    return this.obtener(folio);
  }

  async actualizar(
    folio: string,
    dto: GuardarMovimientoDto,
    rfcUsuario: string,
  ) {
    const actual = await this.porFolio(folio);
    if (!actual) throw new NotFoundException('Folio inexistente');
    this.asegurarNoTransmitido(actual);
    const datos = await this.validarYNormalizar(dto, folio);

    await this.sequelize.transaction(async (transaction) => {
      await actual.update(
        // Si nómina lo había rechazado, al corregirlo vuelve a quedar pendiente por enviar.
        { ...datos.campos, actualizadoPor: rfcUsuario, estatus: 0, estatusMotivo: null },
        { transaction },
      );
      await this.percepciones.destroy({ where: { movimientoId: actual.id }, transaction });
      await this.percepciones.bulkCreate(
        datos.percepciones.map((p, i) => ({
          movimientoId: actual.id,
          orden: i + 1,
          cve: p.cve,
          importe: p.importe,
        })),
        { transaction },
      );
      await this.bitacora.create(
        {
          movimientoId: actual.id,
          folio,
          accion: 'MODIFICAR',
          usuarioRfc: rfcUsuario,
          datos: { ...dto, folio },
        },
        { transaction },
      );
    });
    return this.obtener(folio);
  }

  // ------------------------------------------- validación y envío (los orquesta ValidacionService)

  /** Movimientos de una quincena (el año es el de la fecha del movimiento). */
  filasDeQuincena(anio: number, noQna: number) {
    return this.movimientos.findAll({
      where: {
        anio, noQna,
      },
      order: [['folio', 'ASC']],
    });
  }

  /** Altas y transferencias ya enviadas a nómina que todavía no se aplican en saf (nunca se intentó o falló), con la descripción del puesto. */
  async altasPorRegistrarEnSaf() {
    const filas = await this.movimientos.findAll({
      where: { origen: 'SISTEMA', tipoMov: { [Op.in]: ['A', 'T'] }, estatus: 1, safSincronizadoAt: null },
      order: [['id', 'ASC']],
    });
    const puestos = await this.puestos.findAll({
      where: { id: { [Op.in]: [...new Set(filas.map((m) => m.puestoId).filter((c): c is number => !!c))] } },
    });
    const descripcion = new Map(puestos.map((p) => [p.id, p.descripcion]));
    return filas.map((m) => ({ mov: m, puesto: m.puestoId != null ? (descripcion.get(m.puestoId) ?? '') : '' }));
  }

  /** Guarda el resultado del registro en saf: el id creado o el error, para reintentar. */
  marcarSaf(id: number, resultado: { usuarioId: number } | { error: string }) {
    return this.movimientos.update(
      'usuarioId' in resultado
        ? { safUsuarioId: resultado.usuarioId, safSincronizadoAt: new Date(), safError: null }
        : { safError: resultado.error.slice(0, 250) },
      { where: { id } },
    );
  }

  /** Movimientos de cualquier quincena que nómina todavía no confirma (pendientes o con error). */
  filasPendientes() {
    return this.movimientos.findAll({
      where: { estatus: 0 },
      order: [['noQna', 'DESC'], ['folio', 'ASC']],
    });
  }

  enriquecerFilas(rows: Movimiento[]) {
    return this.enriquecer(rows);
  }

  // ------------------------------------------------- integración con el sistema de nómina

  /** Movimientos que nómina debe tomar (estatus 0 = pendiente), con sus percepciones y descripciones. Los más antiguos primero. */
  async pendientesParaNomina(limite = 200) {
    const filas = await this.movimientos.findAll({
      where: { estatus: 0 },
      include: [{ model: MovimientoPercepcion, separate: true, order: [['orden', 'ASC']] }],
      order: [['id', 'ASC']],
      limit: Math.min(Math.max(limite, 1), 1000),
    });
    const detalle = await this.enriquecer(filas);
    return detalle.map((d, i) => ({
      ...d,
      percepciones: (filas[i].percepciones ?? []).map((p) => ({ cve: p.cve, importe: Number(p.importe) })),
    }));
  }

  /**
   * Nómina confirma que tomó estos folios: pasan a "enviado", se copian al histórico y se ligan a un lote
   * (uno por quincena). Los que ya estaban enviados no se tocan; los que no existen se reportan.
   */
  async confirmarEnvio(folios: string[], sistema: string) {
    const unicos = [...new Set(folios.map((f) => f.trim()).filter(Boolean))];
    const filas = await this.movimientos.findAll({
      where: { folio: { [Op.in]: unicos } },
      include: [{ model: MovimientoPercepcion, separate: true, order: [['orden', 'ASC']] }],
    });
    const existentes = new Set(filas.map((f) => f.folio));
    const noEncontrados = unicos.filter((f) => !existentes.has(f));
    const yaEnviados = filas.filter((f) => f.estatus === 1).map((f) => f.folio);
    const porEnviar = filas.filter((f) => f.estatus !== 1);

    const porQuincena = new Map<string, Movimiento[]>();
    for (const m of porEnviar) {
      const k = `${2000 + Number(m.folio.slice(4, 6))}-${m.noQna}`;
      porQuincena.set(k, [...(porQuincena.get(k) ?? []), m]);
    }

    const confirmados: string[] = [];
    await this.sequelize.transaction(async (t) => {
      const puestoPor = new Map(
        (await this.puestos.findAll({ where: { id: { [Op.in]: [...new Set(porEnviar.map((m) => m.puestoId).filter((c): c is number => !!c))] } }, transaction: t }))
          .map((p) => [p.id, p.clave]),
      );
      for (const [k, grupo] of porQuincena) {
        const [anio, noQna] = k.split('-').map(Number);
        const lote = await this.lotes.create(
          { tipoMov: 'M', anio, noQna, total: grupo.length, estatus: 'enviado', generadoPor: sistema, enviadoAt: new Date() },
          { transaction: t },
        );
        const ahora = new Date();
        for (const m of grupo) {
          const copia = { ...m.get({ plain: true }), puestoClave: m.puestoId != null ? (puestoPor.get(m.puestoId) ?? null) : null };
          const anterior = m.estatus;
          await m.update(
            { estatus: 1, enviadoAt: ahora, estatusMotivo: null, transmitidoPor: sistema, transmitidoAt: ahora, loteId: lote.id },
            { transaction: t },
          );
          await this.historico.create(
            {
              tipoMov: m.tipoMov, movimientoId: m.id, folio: m.folio, loteId: lote.id, anio, noQna, fechaMov: m.fecMov,
              rfc: m.rfc ?? m.curp, curp: m.curp, nombre: m.nombre, puesto: copia.puestoClave,
              dependenciaId: m.dependenciaId, direccionId: m.direccionId, departamentoId: m.departamentoId,
              subtipo: m.subtipoMov, fechaBaja: m.tipoMov === 'B' ? (m.fTerm ?? m.fecMov) : null,
              creadoPor: m.creadoPor, validadoPor: m.validadoPor, transmitidoPor: sistema, datos: copia,
            },
            { transaction: t },
          );
          await this.bitacora.create({ movimientoId: m.id, folio: m.folio, accion: 'TRANSMITIR', usuarioRfc: sistema }, { transaction: t });
          await this.bitacoraGeneral.create(
            {
              tipoMov: m.tipoMov, movimientoId: m.id, folio: m.folio, loteId: lote.id, accion: 'transferencia',
              estatusAnterior: String(anterior), estatusNuevo: '1', anio, noQna, rfcPersonal: m.rfc ?? m.curp, usuarioRfc: sistema,
            },
            { transaction: t },
          );
          confirmados.push(m.folio);
        }
      }
    });
    return { confirmados, yaEnviados, noEncontrados };
  }

  /** Nómina rechaza un movimiento: sigue pendiente (0) y queda el motivo; al corregirlo el motivo se borra. */
  async rechazarEnvio(folio: string, motivo: string, sistema: string) {
    const mov = await this.porFolio(folio);
    if (!mov) throw new NotFoundException('Folio inexistente');
    if (mov.estatus === 1) throw new ConflictException('El movimiento ya fue enviado y confirmado');
    await this.sequelize.transaction(async (transaction) => {
      await mov.update({ estatusMotivo: motivo.slice(0, 250) }, { transaction });
      await this.bitacora.create({ movimientoId: mov.id, folio, accion: 'RECHAZO_NOMINA', usuarioRfc: sistema, datos: { motivo } }, { transaction });
    });
    return { folio, estatus: 0, motivo };
  }

  async eliminar(folio: string, rfcUsuario: string) {
    const mov = await this.porFolio(folio);
    if (!mov) throw new NotFoundException('Folio inexistente');
    this.asegurarNoTransmitido(mov);
    await this.sequelize.transaction(async (transaction) => {
      await this.bitacora.create(
        {
          movimientoId: mov.id, // al borrar el movimiento queda en NULL; el folio y los datos se conservan
          folio,
          accion: 'ELIMINAR',
          usuarioRfc: rfcUsuario,
          datos: mov.get({ plain: true }),
        },
        { transaction },
      );
      await mov.destroy({ transaction });
    });
    return { folio, eliminado: true };
  }

  private asegurarNoTransmitido(mov: Movimiento) {
    if (mov.estatus === 1) {
      throw new ForbiddenException(
        'El movimiento ya está transmitido a nómina, es imposible modificarlo',
      );
    }
  }

  // ------------------------------------------------------------- validaciones

  /**
   * Reglas de CAP-MOP.p (procedure salvar-inf y triggers de captura) trasladadas al servidor.
   * Devuelve los campos listos para guardar y las percepciones validadas.
   */
  /**
   * Problemas con el RFC y la CURP de una alta: deben coincidir y ser únicos en saf (y entre las altas
   * ya capturadas). Sirve tanto al guardar como para avisar en pantalla antes de guardar.
   */
  async verificarIdentidad(rfc: string, curp: string, subtipo: string, folioActual?: string): Promise<string[]> {
    const nuevoIngreso = !['REI', 'RIN'].includes(subtipo.toUpperCase());
    const problemas = await this.saf.verificarIdentidad({ rfc, curp, nuevoIngreso });
    if (nuevoIngreso && rfc && curp) {
      const repetida = await this.movimientos.findOne({
        where: {
          tipoMov: 'A',
          subtipoMov: 'NUE',
          [Op.or]: [{ rfc: rfc.toUpperCase() }, { curp: curp.toUpperCase() }],
          ...(folioActual ? { folio: { [Op.ne]: folioActual } } : {}),
        },
      });
      if (repetida) problemas.push(`Ya hay una alta capturada con ese RFC o CURP (folio ${repetida.folio})`);
    }
    return problemas;
  }

  private async validarYNormalizar(dto: GuardarMovimientoDto, folioActual?: string) {
    const hoy = fechaHoyMexico();
    if (dto.fecMov.slice(0, 4) !== hoy.slice(0, 4)) {
      throw new BadRequestException(
        'El año de la fecha del movimiento no coincide con el año actual',
      );
    }

    // Transferencia: el subtipo es siempre TRA.
    const subtipo = dto.tipoMov === 'T' ? 'TRA' : dto.subtipoMov.toUpperCase();
    const subtipoFila = await this.subtipos.findOne({ where: { tipo: dto.tipoMov, clave: subtipo, activo: true } });
    if (!subtipoFila) {
      throw new BadRequestException(
        'El subtipo no corresponde al tipo de movimiento',
      );
    }

    const clave = `${dto.tipoMov}${subtipo}`;
    const esAlta = dto.tipoMov === 'A';
    const esReingreso = clave === 'AREI' || clave === 'ARIN';
    const curp = dto.curp.trim().toUpperCase();

    if (esAlta) {
      // En una alta la CURP se captura a mano: se revisa su estructura y dígito verificador.
      const errorCurp = errorDeCurp(curp);
      if (errorCurp) throw new BadRequestException(errorCurp);
      const rfcAlta = dto.rfc?.trim().toUpperCase() ?? '';
      if (rfcAlta.length !== 10) {
        throw new BadRequestException('El RFC (10 caracteres) es obligatorio en una alta');
      }
      const problemas = await this.verificarIdentidad(rfcAlta, curp, subtipo, folioActual);
      if (problemas.length) throw new BadRequestException(problemas);
    }

    const empleado = await this.empleados.buscarPorCurp(curp);
    if (esAlta) {
      // Una alta nueva no puede existir ya en nómina (los reingresos sí).
      if (!esReingreso && empleado) {
        throw new BadRequestException(
          `Esta CURP ya existe en nómina para el empleado ${empleado.nombre}`,
        );
      }
      if (!dto.tipCon)
        throw new BadRequestException(
          'El tipo de contrato no puede ir en blanco',
        );
    } else if (!empleado) {
      // Una promoción se elige de la plantilla activa (saf.s_usuario, Estado = 1); los demás tipos siguen
      // exigiendo que la CURP esté en nómina.
      const enPlantilla =
        PLANTILLA_ACTIVA.includes(dto.tipoMov)
          ? await this.plantilla.findOne({
              where: { Estado: 1, [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), curp.slice(0, 10))] },
            })
          : null;
      if (!enPlantilla) {
        throw new BadRequestException(
          PLANTILLA_ACTIVA.includes(dto.tipoMov)
            ? 'Esta CURP no pertenece a ninguna persona activa de la plantilla'
            : 'Esta CURP no pertenece a ningún empleado',
        );
      }
    }

    // La licencia no captura adscripción, puesto ni rango; los demás tipos sí.
    if (dto.dependenciaId) await this.validarAdscripcion(dto);
    const puesto = dto.puestoClave ? await this.puestos.findOne({ where: { clave: dto.puestoClave } }) : null;
    if (dto.tipoMov !== 'L' && dto.tipoMov !== 'T' && dto.tipoMov !== 'B' && !puesto) throw new BadRequestException('Puesto inexistente');

    if (dto.tipoMov === 'L') {
      if (!dto.fAlta || !dto.fTerm) throw new BadRequestException('La licencia requiere fecha de inicio y fecha de fin');
      if (dto.fTerm < dto.fAlta) throw new BadRequestException('La fecha de fin no puede ser anterior a la de inicio');
    }
    if (dto.tipoMov === 'B' && !dto.fTerm) {
      throw new BadRequestException(
        'La fecha de término es obligatoria en una baja',
      );
    }
    if (dto.fAlta && dto.fTerm && dto.fTerm < dto.fAlta) {
      throw new BadRequestException(
        'La fecha de término no puede ser anterior a la fecha de alta',
      );
    }

    // Transferencia, licencia y baja no capturan puesto, sueldo, horario ni banco: se conservan los que la
    // persona ya tiene (nómina o su último movimiento), para que el historial y nómina los reciban completos.
    const copiaDatos = ['T', 'L', 'B'].includes(dto.tipoMov);
    const actuales = copiaDatos ? await this.datosPuesto(curp) : null;
    const puestoActual = actuales?.puestoClave
      ? await this.puestos.findOne({ where: { clave: actuales.puestoClave } })
      : null;
    const puestoFinal = puestoActual ?? puesto;

    const percepciones = actuales
      ? actuales.percepciones.slice(0, MAX_PERCEPCIONES).map((p) => ({ cve: p.cve, importe: redondear(p.importe) }))
      : await this.validarPercepciones(dto, puesto?.nivel ?? 0, esAlta);

    // Nombre del puesto según la plantilla: queda en el historial aunque el movimiento no capture puesto.
    const personaPlantilla = PLANTILLA_ACTIVA.includes(dto.tipoMov)
      ? await this.plantilla.findOne({ where: { Estado: 1, [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), curp.slice(0, 10))] } })
      : null;

    // Alta que sustituye una plaza: nombre y puesto de la persona sustituida, tomados de la plantilla (saf).
    let sustituido: { sustituyePlaza: boolean; sustituidoRfc: string | null; sustituidoNombre: string | null; sustituidoPuesto: string | null } = {
      sustituyePlaza: false, sustituidoRfc: null, sustituidoNombre: null, sustituidoPuesto: null,
    };
    if (esAlta && dto.sustituyePlaza) {
      const rfcSust = (dto.sustituidoRfc ?? '').trim().toUpperCase();
      const persona = rfcSust ? await this.plantilla.findOne({ where: { N_Usuario: rfcSust } }) : null;
      if (!persona) throw new BadRequestException('La persona a la que sustituye no existe en la plantilla');
      sustituido = {
        sustituyePlaza: true,
        sustituidoRfc: rfcSust,
        sustituidoNombre: persona.Nombre.slice(0, 120),
        sustituidoPuesto: (persona.Puesto ?? '').slice(0, 150) || null,
      };
    }

    // Transferencia: se cambia a la persona de adscripción y se conserva la anterior (la de la plantilla al capturar).
    let adscripcionAnterior: { dependenciaAntId: number | null; direccionAntId: number | null; departamentoAntId: number | null } = {
      dependenciaAntId: null, direccionAntId: null, departamentoAntId: null,
    };
    if (dto.tipoMov === 'T') {
      const previo = folioActual ? await this.porFolio(folioActual) : null;
      if (previo?.dependenciaAntId != null) {
        // Al editar se respeta la adscripción anterior original.
        adscripcionAnterior = {
          dependenciaAntId: previo.dependenciaAntId, direccionAntId: previo.direccionAntId, departamentoAntId: previo.departamentoAntId,
        };
      } else {
        const persona = await this.plantilla.findOne({
          where: { Estado: 1, [Op.and]: [sqlWhere(fn('substr', col('curp'), 1, 10), curp.slice(0, 10))] },
        });
        adscripcionAnterior = {
          dependenciaAntId: persona?.id_Dependencia ?? null,
          direccionAntId: persona?.id_Direccion ?? null,
          departamentoAntId: persona?.id_Departamento ?? null,
        };
      }
      if (!dto.dependenciaId) throw new BadRequestException('La transferencia requiere la nueva dependencia');
      if (
        adscripcionAnterior.dependenciaAntId === dto.dependenciaId &&
        (adscripcionAnterior.direccionAntId ?? null) === (dto.direccionId ?? null) &&
        (adscripcionAnterior.departamentoAntId ?? null) === (dto.departamentoId ?? null)
      ) {
        throw new BadRequestException('La nueva adscripción debe ser distinta a la anterior');
      }
    }

    const total = redondear(percepciones.reduce((s, p) => s + p.importe, 0));
    const anteriores =
      dto.tipoMov === 'P' || dto.tipoMov === 'T'
        ? await this.empleados.percepcionesAnteriores(curp)
        : null;

    const nombres = dto.nombres.trim().toUpperCase();
    const primerApellido = dto.primerApellido.trim().toUpperCase();
    const segundoApellido = dto.segundoApellido?.trim().toUpperCase() || null;
    const nombreCompleto = [primerApellido, segundoApellido, nombres]
      .filter(Boolean)
      .join(' ');
    if (nombreCompleto.length > 100) {
      throw new BadRequestException(
        'El nombre completo (apellidos y nombres) no puede pasar de 100 caracteres',
      );
    }

    return {
      percepciones,
      total,
      campos: {
        fecMov: dto.fecMov,
        noQna: dto.noQna,
        tipoMov: dto.tipoMov,
        subtipoMov: subtipo,
        curp,
        rfc: dto.rfc?.trim().toUpperCase() || empleado?.rfc || null,
        homoclave: dto.homoclave?.trim().toUpperCase() || null,
        nombre: nombreCompleto,
        nombres,
        primerApellido,
        segundoApellido,
        // En las altas salen de la CURP (ya validada), no de lo que mande el cliente.
        sexo: (esAlta ? datosDeCurp(curp)?.sexo : dto.sexo) ?? null,
        fechaNacimiento: esAlta ? (datosDeCurp(curp)?.fechaNacimiento ?? null) : null,
        entidadNacimiento: esAlta ? (datosDeCurp(curp)?.entidadNacimiento ?? null) : null,
        adsAnt: null,
        adsAct: null,
        dependenciaId: dto.dependenciaId || null,
        direccionId: dto.direccionId ?? null,
        departamentoId: dto.departamentoId ?? null,
        ...adscripcionAnterior,
        puestoId: puestoFinal?.id ?? null,
        puestoNombre: puestoFinal ? null : (personaPlantilla?.Puesto ?? '').slice(0, 150) || null,
        subtipoMovimientoId: subtipoFila.id,
        rango: actuales?.rango || dto.rango || null,
        percepA: anteriores,
        tipCon: actuales?.tipCon || dto.tipCon || null,
        tipoNomina: actuales?.tipoNomina || dto.tipoNomina,
        fAlta: dto.fAlta ?? (esAlta ? null : (empleado?.fAlta ?? null)),
        fTerm: dto.fTerm ?? null,
        // La columna reemp (60) conserva el nombre de la persona sustituida para las salidas que ya la usan.
        reemp: sustituido.sustituidoNombre?.slice(0, 60) ?? (dto.reemp?.trim().toUpperCase() || null),
        ...sustituido,
        horario: actuales?.horario ?? dto.horario ?? null,
        hMat: actuales?.hMat ?? dto.hMat ?? null,
        hVes: actuales?.hVes ?? dto.hVes ?? null,
        // El histórico trae algunos valores de tarjeta que no son 0/1: no se arrastran.
        tarj: actuales ? ([0, 1].includes(actuales.tarj as number) ? actuales.tarj : null) : (dto.tarj ?? null),
        ctaBan: actuales?.ctaBan ?? dto.ctaBan ?? (esAlta ? null : (empleado?.ctaBan ?? null)),
        obs: dto.obs?.trim() || null,
        documOk: dto.documOk ?? 'N',
      },
    };
  }

  /**
   * Percepciones: máximo 7, sin claves repetidas, cada clave debe existir en el catálogo de la nómina,
   * y las claves ligadas al tabulador (sueldo 01/05, gratificación 12, compensación 11) se recalculan
   * desde nivel/rango en altas, promociones y transferencias.
   */
  private async validarPercepciones(
    dto: GuardarMovimientoDto,
    nivel: number,
    esAlta: boolean,
  ) {
    const lineas = dto.percepciones ?? [];
    if (lineas.length > MAX_PERCEPCIONES) {
      throw new BadRequestException(
        `Un movimiento admite máximo ${MAX_PERCEPCIONES} percepciones`,
      );
    }
    if (new Set(lineas.map((l) => l.cve)).size !== lineas.length) {
      throw new BadRequestException('Hay claves de percepción repetidas');
    }
    if (esAlta && lineas.length === 0) {
      throw new BadRequestException('Un alta requiere al menos una percepción');
    }

    if (lineas.length) {
      const cat = await this.catPercepciones.findAll({
        where: {
          tipoNomina: dto.tipoNomina,
          activo: true,
          cve: { [Op.in]: lineas.map((l) => l.cve) },
        },
      });
      const existentes = new Set(cat.map((c) => c.cve));
      const faltantes = lineas
        .filter((l) => !existentes.has(l.cve))
        .map((l) => l.cve);
      if (faltantes.length) {
        throw new BadRequestException(
          `Clave(s) ${faltantes.join(', ')} inexistente(s) en el catálogo para el tipo de nómina ${
            TIPOS_NOMINA[dto.tipoNomina] ?? dto.tipoNomina
          }`,
        );
      }
    }

    if (!lineas.length) return [];
    const recalcula =
      dto.tipoMov === 'A' || dto.tipoMov === 'P' || dto.tipoMov === 'T';
    if (!recalcula)
      return lineas.map((l) => ({ cve: l.cve, importe: redondear(l.importe) }));

    const { impNivel, impRango, impComp } =
      await this.empleados.importesTabulador(nivel, dto.rango);
    return lineas.map((l) => {
      const porTabulador: Record<number, number> = {
        [CVE_SUELDO]: impNivel,
        [CVE_SUELDO_COMPACTADO]: impNivel,
        [CVE_GRATIFICACION]: impRango,
        [CVE_COMPENSACION]: impComp,
      };
      const importe =
        l.cve in porTabulador
          ? porTabulador[l.cve] * FACTOR_TABULADOR
          : l.importe;
      return { cve: l.cve, importe: redondear(importe) };
    });
  }

  // --------------------------------------------------------------- exportación

  /** Exporta a Excel la consulta por periodo (equivale a MCONS-AC / MCONS-TO y su salida a Excel). */
  async exportarExcel(f: FiltroMovimientosDto): Promise<Buffer> {
    const rows = await this.movimientos.findAll({
      where: this.construirWhere(f),
      order: [
        ['noQna', 'ASC'],
        ['folio', 'ASC'],
      ],
      include: [
        {
          model: MovimientoPercepcion,
          separate: true,
          order: [['orden', 'ASC']],
        },
      ],
    });
    const detalle = await this.enriquecer(rows);

    const filas = detalle.map((d, i) => {
      const mov = rows[i];
      const total = (mov.percepciones ?? []).reduce(
        (s, p) => s + Number(p.importe),
        0,
      );
      return {
        FOLIO: d.folio,
        FECHA: d.fecMov,
        QNA: d.noQna,
        TIPO: d.tipoMovNombre,
        SUBTIPO: d.subtipoMovNombre,
        CURP: d.curp,
        RFC: `${d.rfc ?? ''}${(mov.homoclave ?? '')}`,
        NOMBRE: d.nombre,
        ADSCRIPCION: d.adscripcion ?? '',
        PUESTO: d.puesto ?? '',
        NIVEL: d.nivel ?? '',
        RANGO: d.rango,
        CONTRATO: FORMAS_CONTRATACION[mov.tipCon ?? ''] ?? '',
        NOMINA: TIPOS_NOMINA[mov.tipoNomina] ?? mov.tipoNomina,
        'A PARTIR': mov.fAlta ?? '',
        'F. TERMINO': mov.fTerm ?? '',
        HORARIO: HORARIOS[mov.horario ?? ''] ?? '',
        'TOTAL PERCEPCIONES': redondear(total),
        DOCUMENTACION: mov.documOk === 'S' ? 'COMPLETA' : 'INCOMPLETA',
        ESTATUS: mov.estatus === 1 ? 'ENVIADO A NÓMINA' : 'PENDIENTE POR ENVIAR',
        OBSERVACIONES: mov.obs ?? '',
      };
    });


    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      libro,
      XLSX.utils.json_to_sheet(filas),
      'Movimientos',
    );
    return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }
}
