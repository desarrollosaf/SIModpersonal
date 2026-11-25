import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CATALOGOS, Campo, ConfigCatalogo } from './catalogos.config';

type Fila = Record<string, unknown>;
type Datos = Record<string, unknown>;

const q = (id: string) => `\`${id}\``;

/**
 * CRUD genérico de catálogos, dirigido por catalogos.config.ts. Solo se usan nombres de tabla y
 * columna que vienen de esa configuración (nunca del cliente); los valores van siempre como parámetros.
 */
@Injectable()
export class CatalogosAdminService {
  constructor(
    @InjectConnection() private readonly propia: Sequelize,
    @InjectConnection('external') private readonly externa: Sequelize,
  ) {}

  private cx(c: ConfigCatalogo): Sequelize {
    return c.conexion === 'externa' ? this.externa : this.propia;
  }

  private activo(c: ConfigCatalogo): string {
    return c.columnaActivo ?? 'activo';
  }

  private marcas(c: ConfigCatalogo) {
    return c.marcas ?? { creado: 'created_at', modificado: 'updated_at' };
  }

  private config(clave: string): ConfigCatalogo {
    const c = CATALOGOS.find((x) => x.clave === clave);
    if (!c) throw new NotFoundException(`El catálogo ${clave} no existe`);
    return c;
  }

  private llaveDe(c: ConfigCatalogo, id: string): Record<string, string> {
    const partes = id.split('~');
    if (partes.length !== c.pk.length) throw new BadRequestException('Identificador inválido');
    return Object.fromEntries(c.pk.map((k, i) => [k, partes[i]]));
  }

  private whereLlave(c: ConfigCatalogo, llave: Record<string, unknown>) {
    return c.pk.map((k) => `${q(k)} = :pk_${k}`).join(' AND ');
  }

  private paramsLlave(c: ConfigCatalogo, llave: Record<string, unknown>) {
    return Object.fromEntries(c.pk.map((k) => [`pk_${k}`, llave[k]]));
  }

  listaCatalogos() {
    return CATALOGOS.map(({ clave, titulo, descripcion }) => ({ clave, titulo, descripcion }));
  }

  async meta(clave: string) {
    const c = this.config(clave);
    const campos = await Promise.all(
      c.campos.map(async (campo) => {
        let opciones = campo.opciones;
        if (campo.ref) {
          const filas = await this.cx(c).query<Fila>(
            `SELECT ${q(campo.ref.valor)} AS valor, ${q(campo.ref.etiqueta)} AS etiqueta FROM ${q(campo.ref.tabla)} ORDER BY 1`,
            { type: QueryTypes.SELECT },
          );
          opciones = filas.map((f) => ({ valor: f['valor'] as string | number, etiqueta: String(f['etiqueta']) }));
        }
        return { nombre: campo.nombre, etiqueta: campo.etiqueta, tipo: campo.tipo, requerido: !!campo.requerido, max: campo.max, opciones, soloAlta: !!campo.soloAlta, ocultarEnTabla: !!campo.ocultarEnTabla, ayuda: campo.ayuda };
      }),
    );
    return {
      clave: c.clave, titulo: c.titulo, descripcion: c.descripcion, pk: c.pk, campos,
      filtros: c.filtros ?? [], borradoLogico: c.borradoLogico, campoActivo: this.activo(c), conBitacora: !!c.bitacora,
    };
  }

  async listar(clave: string, p: { search?: string; page?: number; limit?: number; filtros?: Record<string, string> }) {
    const c = this.config(clave);
    const limit = Math.min(Math.max(p.limit ?? 20, 1), 100);
    const page = Math.max(p.page ?? 1, 1);
    const donde: string[] = [];
    const replacements: Record<string, unknown> = {};

    const texto = (p.search ?? '').trim();
    if (texto) {
      donde.push(`(${c.busqueda.map((col) => `CAST(${q(col)} AS CHAR) LIKE :search`).join(' OR ')})`);
      replacements['search'] = `%${texto}%`;
    }
    for (const col of c.filtros ?? []) {
      const v = p.filtros?.[col];
      if (v !== undefined && v !== '') {
        donde.push(`${q(col)} = :f_${col}`);
        replacements[`f_${col}`] = v;
      }
    }
    const where = donde.length ? `WHERE ${donde.join(' AND ')}` : '';
    const [{ total }] = await this.cx(c).query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${q(c.tabla)} ${where}`,
      { replacements, type: QueryTypes.SELECT },
    );
    const columnas = [...new Set([...c.pk, ...c.campos.map((x) => x.nombre)])].map(q).join(', ');
    const filas = await this.cx(c).query<Fila>(
      `SELECT ${columnas} FROM ${q(c.tabla)} ${where} ORDER BY ${c.orden} LIMIT :limit OFFSET :offset`,
      { replacements: { ...replacements, limit, offset: (page - 1) * limit }, type: QueryTypes.SELECT },
    );
    return {
      total: Number(total),
      page,
      limit,
      filas: filas.map((f) => ({ ...f, _id: c.pk.map((k) => f[k]).join('~') })),
    };
  }

  async crear(clave: string, datos: Datos, usuarioRfc: string) {
    const c = this.config(clave);
    const limpio = await this.validar(c, datos, null);
    for (const [destino, origen] of Object.entries(c.copiar ?? {})) limpio[destino] = limpio[origen];
    Object.assign(limpio, c.extrasAlta ?? {});
    const { creado, modificado } = this.marcas(c);
    return this.cx(c).transaction(async (t) => {
      const columnas = Object.keys(limpio);
      await this.ejecutar(
        c,
        `INSERT INTO ${q(c.tabla)} (${columnas.map(q).join(', ')}, ${q(creado)}, ${q(modificado)})
         VALUES (${columnas.map((k) => `:${k}`).join(', ')}, NOW(), NOW())`,
        limpio, t,
      );
      await this.efectosDespuesDeGuardar(c, limpio, t);
      await this.bitacora(c, limpio, 'alta', null, null, null, usuarioRfc, t);
      return { ok: true };
    });
  }

  async actualizar(clave: string, id: string, datos: Datos, usuarioRfc: string) {
    const c = this.config(clave);
    const llave = this.llaveDe(c, id);
    const actual = await this.obtener(c, llave);
    const limpio = await this.validar(c, datos, actual);
    const cambios = Object.entries(limpio).filter(([k, v]) => !this.igual(actual[k], v));
    if (!cambios.length) return { ok: true, cambios: 0 };

    for (const [destino, origen] of Object.entries(c.copiar ?? {})) {
      if (origen in limpio && !cambios.some(([k]) => k === destino)) cambios.push([destino, limpio[origen]]);
    }
    return this.cx(c).transaction(async (t) => {
      const sets = cambios.map(([k]) => `${q(k)} = :${k}`).join(', ');
      await this.ejecutar(
        c,
        `UPDATE ${q(c.tabla)} SET ${sets}, ${q(this.marcas(c).modificado)} = NOW() WHERE ${this.whereLlave(c, llave)}`,
        { ...Object.fromEntries(cambios), ...this.paramsLlave(c, llave) }, t,
      );
      await this.efectosDespuesDeGuardar(c, { ...actual, ...limpio }, t);
      for (const [k, v] of cambios) {
        const accion = k === this.activo(c) ? (v ? 'reactivacion' : 'baja') : 'modificacion';
        await this.bitacora(c, { ...actual, ...limpio }, accion, k, actual[k], v, usuarioRfc, t);
      }
      return { ok: true, cambios: cambios.length };
    });
  }

  async eliminar(clave: string, id: string, usuarioRfc: string) {
    const c = this.config(clave);
    const llave = this.llaveDe(c, id);
    const actual = await this.obtener(c, llave);

    if (c.borradoLogico) {
      return this.actualizar(clave, id, { [this.activo(c)]: 0 }, usuarioRfc);
    }
    for (const d of c.dependencias ?? []) {
      const columna = c.pk.length === 1 ? c.pk[0] : null;
      if (!columna) continue;
      const [{ n }] = await this.cx(c).query<{ n: number }>(
        `SELECT COUNT(*) AS n FROM ${q(d.tabla)} WHERE ${q(d.columna)} = :v`,
        { replacements: { v: actual[columna] }, type: QueryTypes.SELECT },
      );
      if (Number(n) > 0) throw new ConflictException(`No se puede eliminar: tiene ${n} ${d.nombre} relacionados.`);
    }
    return this.cx(c).transaction(async (t) => {
      try {
        await this.ejecutar(c, `DELETE FROM ${q(c.tabla)} WHERE ${this.whereLlave(c, llave)}`, this.paramsLlave(c, llave), t);
      } catch (e) {
        throw this.traducir(e);
      }
      await this.bitacora(c, actual, 'baja', null, null, null, usuarioRfc, t);
      return { ok: true };
    });
  }

  async historial(clave: string, id: string) {
    const c = this.config(clave);
    if (!c.bitacora) return [];
    const actual = await this.obtener(c, this.llaveDe(c, id));
    const llave = c.bitacora.llave(actual);
    const donde = Object.keys(llave).map((k) => `${q(k)} = :${k}`).join(' AND ');
    return this.cx(c).query<Fila>(
      `SELECT * FROM ${q(c.bitacora.tabla)} WHERE ${donde} ORDER BY id DESC LIMIT 100`,
      { replacements: llave, type: QueryTypes.SELECT },
    );
  }

  // ───────────── internos ─────────────

  private async obtener(c: ConfigCatalogo, llave: Record<string, unknown>): Promise<Fila> {
    const [fila] = await this.cx(c).query<Fila>(
      `SELECT * FROM ${q(c.tabla)} WHERE ${this.whereLlave(c, llave)} LIMIT 1`,
      { replacements: this.paramsLlave(c, llave), type: QueryTypes.SELECT },
    );
    if (!fila) throw new NotFoundException('El registro no existe');
    return fila;
  }

  private igual(a: unknown, b: unknown): boolean {
    if (a == null && b == null) return true;
    if (typeof a === 'boolean') a = a ? 1 : 0;
    return String(a ?? '') === String(b ?? '');
  }

  private async validar(c: ConfigCatalogo, datos: Datos, actual: Fila | null): Promise<Datos> {
    const limpio: Datos = {};
    const errores: string[] = [];
    for (const campo of c.campos) {
      if (actual && campo.soloAlta) continue;
      if (!(campo.nombre in datos)) {
        if (!actual && campo.requerido) errores.push(`${campo.etiqueta} es obligatorio`);
        if (!actual && campo.tipo === 'bool') limpio[campo.nombre] = campo.nombre === this.activo(c) ? 1 : 0;
        continue;
      }
      const r = await this.convertir(c, campo, datos[campo.nombre]);
      if (r.error) errores.push(r.error);
      else limpio[campo.nombre] = r.valor;
    }
    if (errores.length) throw new BadRequestException(errores);
    this.derivados(c, limpio);
    return limpio;
  }

  private async convertir(c: ConfigCatalogo, campo: Campo, bruto: unknown): Promise<{ valor?: unknown; error?: string }> {
    const vacio = bruto === null || bruto === undefined || (typeof bruto === 'string' && bruto.trim() === '');
    if (vacio) {
      if (campo.requerido) return { error: `${campo.etiqueta} es obligatorio` };
      // Las columnas NOT NULL sin valor se guardan en cero o vacías; las demás, en NULL.
      if (campo.tipo === 'bool' || campo.tipo === 'decimal') return { valor: 0 };
      if (campo.tipo === 'texto') return { valor: null };
      return { valor: null };
    }
    switch (campo.tipo) {
      case 'texto': {
        const v = String(bruto).trim().toUpperCase();
        if (campo.max && v.length > campo.max) return { error: `${campo.etiqueta} admite máximo ${campo.max} caracteres` };
        return { valor: v };
      }
      case 'numero': {
        const n = Number(bruto);
        if (!Number.isInteger(n) || n < 0) return { error: `${campo.etiqueta} debe ser un número entero` };
        return { valor: n };
      }
      case 'decimal': {
        const n = Number(bruto);
        if (!Number.isFinite(n) || n < 0) return { error: `${campo.etiqueta} debe ser un importe válido` };
        return { valor: Math.round(n * 1000) / 1000 };
      }
      case 'bool':
        return { valor: bruto === true || bruto === 1 || bruto === '1' || bruto === 'true' ? 1 : 0 };
      case 'select': {
        let opciones = campo.opciones?.map((o) => o.valor);
        if (campo.ref) {
          const filas = await this.cx(c).query<Fila>(
            `SELECT ${q(campo.ref.valor)} AS valor FROM ${q(campo.ref.tabla)}`,
            { type: QueryTypes.SELECT },
          );
          opciones = filas.map((f) => f['valor'] as string | number);
        }
        const hallada = opciones?.find((o) => String(o) === String(bruto));
        if (hallada === undefined) return { error: `${campo.etiqueta} no es válido` };
        return { valor: hallada };
      }
    }
  }

  /** Columnas que se calculan a partir de otras. */
  private derivados(c: ConfigCatalogo, limpio: Datos): void {
    // cat_subtipos_movimiento.tipo repite la letra del tipo de movimiento; se llena en efectosDespuesDeGuardar.
    void c; void limpio;
  }

  private async efectosDespuesDeGuardar(c: ConfigCatalogo, fila: Fila | Datos, t: Transaction): Promise<void> {
    if (c.tabla === 'cat_subtipos_movimiento') {
      await this.ejecutar(
        c,
        `UPDATE cat_subtipos_movimiento s JOIN cat_tipos_movimiento t ON t.id = s.tipo_movimiento_id
         SET s.tipo = t.clave WHERE s.tipo_movimiento_id = :tipo`,
        { tipo: fila['tipo_movimiento_id'] }, t,
      );
    }
    // Solo puede haber una versión vigente del tabulador: al marcar una, las demás pasan a histórica.
    if (c.tabla === 'tabulador_versiones' && fila['estatus'] === 'vigente') {
      const id = fila['id'] ?? (await this.propia.query<{ id: number }>(
        'SELECT id FROM tabulador_versiones WHERE clave = :clave', { replacements: { clave: fila['clave'] }, type: QueryTypes.SELECT, transaction: t },
      ))[0]?.id;
      await this.ejecutar(
        c,
        `UPDATE tabulador_versiones SET estatus = 'historica', updated_at = NOW() WHERE estatus = 'vigente' AND id <> :id`,
        { id }, t,
      );
    }
  }

  private async bitacora(
    c: ConfigCatalogo, registro: Fila | Datos, accion: string, campo: string | null,
    anterior: unknown, nuevo: unknown, usuarioRfc: string, t: Transaction,
  ): Promise<void> {
    const b = c.bitacora;
    if (!b) return;
    const valor = (v: unknown) => (v == null ? null : b.decimales ? Number(v) : String(v).slice(0, 80));
    const fila: Record<string, unknown> = {
      ...b.llave(registro),
      accion,
      ...(campo ? (b.campo ? b.campo(campo) : { campo }) : {}),
      valor_anterior: valor(anterior),
      valor_nuevo: valor(nuevo),
      usuario_rfc: (usuarioRfc || '').slice(0, 20),
    };
    const cols = Object.keys(fila);
    await this.ejecutar(
      c,
      `INSERT INTO ${q(b.tabla)} (${cols.map(q).join(', ')}, created_at) VALUES (${cols.map((k) => `:${k}`).join(', ')}, NOW())`,
      fila, t,
    );
  }

  private async ejecutar(c: ConfigCatalogo, sql: string, replacements: Record<string, unknown>, t: Transaction) {
    try {
      return await this.cx(c).query(sql, { replacements, transaction: t });
    } catch (e) {
      throw this.traducir(e);
    }
  }

  private traducir(e: unknown): Error {
    const code = (e as { original?: { code?: string } })?.original?.code;
    if (code === 'ER_DUP_ENTRY') return new ConflictException('Ya existe un registro con esos datos (clave repetida).');
    if (code === 'ER_ROW_IS_REFERENCED_2' || code === 'ER_ROW_IS_REFERENCED') {
      return new ConflictException('No se puede eliminar: el registro está en uso.');
    }
    return e as Error;
  }
}
