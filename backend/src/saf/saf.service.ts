import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import * as bcrypt from 'bcryptjs';

export interface AltaSaf {
  /** RFC de 10 caracteres (sin homoclave): es s_usuario.N_Usuario y s_users.username. */
  rfc: string;
  curp: string;
  /** Nombre completo PATERNO MATERNO NOMBRES (s_usuario.Nombre). */
  nombre: string;
  primerApellido: string | null;
  segundoApellido: string | null;
  dependenciaId: number | null;
  direccionId: number | null;
  departamentoId: number | null;
  /** Descripción del puesto (texto, como lo guarda s_usuario). */
  puesto: string;
  /** Fecha de ingreso AAAA-MM-DD. */
  fechaIngreso: string;
}

export interface ResultadoSaf {
  estado: 'creado' | 'existente';
  idUsuario: number;
}

/**
 * Registra en la base saf (externa) a la persona que ingresa por una alta:
 *   - saf.s_usuario  (datos de la persona; Contrasena = RFC, Estado = 1)
 *   - saf.users_safs (acceso al sistema: rfc, password = bcrypt del RFC, cambio_contrasena 0)
 *   - saf.s_users    (mismo id; username = RFC; password = bcrypt del RFC; Level 0, rango 4)
 * Son los valores que ya tienen los últimos ingresos de saf. Es repetible: si el RFC ya existe en
 * s_usuario no se duplica.
 */
@Injectable()
export class SafService {
  constructor(@InjectConnection('external') private readonly saf: Sequelize) {}

  /**
   * Valida el RFC y la CURP de una alta contra saf:
   *  1. Coinciden: el RFC de 10 caracteres son los primeros 10 de la CURP.
   *  2. Nuevo ingreso: ni el RFC (s_usuario.N_Usuario / s_users.username) ni la CURP (s_usuario.curp)
   *     existen ya en saf, es decir, son únicos.
   *  3. Reingreso o reincorporación: la persona ya existe, pero su RFC y su CURP deben ser de la misma
   *     persona (no de dos distintas).
   * Devuelve la lista de problemas (vacía si todo está bien).
   */
  async verificarIdentidad(i: { rfc: string; curp: string; nuevoIngreso: boolean }): Promise<string[]> {
    const rfc = (i.rfc ?? '').trim().toUpperCase();
    const curp = (i.curp ?? '').trim().toUpperCase();
    const problemas: string[] = [];

    if (curp.slice(0, 10) !== rfc) {
      problemas.push(`El RFC (${rfc}) no coincide con los primeros 10 caracteres de la CURP (${curp.slice(0, 10)})`);
    }
    if (!rfc || !curp) return problemas;

    const buscar = <T extends object>(sql: string, replacements: Record<string, string>) =>
      this.saf.query<T>(sql, { replacements, type: QueryTypes.SELECT });
    const [porRfc, porUsername, porCurp, porLogin] = await Promise.all([
      buscar<{ Nombre: string; curp: string | null }>('SELECT Nombre, curp FROM s_usuario WHERE N_Usuario = :rfc', { rfc }),
      buscar<{ id: number }>('SELECT id FROM s_users WHERE username = :rfc', { rfc }),
      buscar<{ Nombre: string; N_Usuario: string }>('SELECT Nombre, N_Usuario FROM s_usuario WHERE curp = :curp', { curp }),
      buscar<{ id: number }>('SELECT id FROM users_safs WHERE rfc = :rfc', { rfc }),
    ]);

    if (i.nuevoIngreso) {
      if (porRfc.length || porUsername.length || porLogin.length) {
        problemas.push(`El RFC ${rfc} ya existe en saf${porRfc[0] ? ` (${porRfc[0].Nombre})` : ''}`);
      }
      if (porCurp.length) {
        problemas.push(`La CURP ${curp} ya existe en saf (${porCurp[0].Nombre}, RFC ${porCurp[0].N_Usuario})`);
      }
    } else {
      if (porRfc[0]?.curp && porRfc[0].curp.toUpperCase() !== curp) {
        problemas.push(`El RFC ${rfc} en saf pertenece a otra CURP (${porRfc[0].curp})`);
      }
      if (porCurp[0] && porCurp[0].N_Usuario.toUpperCase() !== rfc) {
        problemas.push(`La CURP ${curp} en saf pertenece a otro RFC (${porCurp[0].N_Usuario})`);
      }
    }
    return problemas;
  }

  /**
   * Transferencia: cambia la adscripción de la persona en saf.s_usuario (dependencia, dirección y departamento).
   * La persona se identifica por su RFC, que son los primeros 10 caracteres de la CURP. Es repetible.
   */
  async aplicarTransferencia(t: {
    curp: string;
    dependenciaId: number | null;
    direccionId: number | null;
    departamentoId: number | null;
  }): Promise<{ idUsuario: number }> {
    const rfc = t.curp.trim().toUpperCase().slice(0, 10);
    return this.saf.transaction(async (tx) => {
      const filas = await this.saf.query<{ id_Usuario: number }>(
        'SELECT id_Usuario FROM s_usuario WHERE N_Usuario = :rfc AND Estado = 1 LIMIT 1',
        { replacements: { rfc }, type: QueryTypes.SELECT, transaction: tx },
      );
      if (!filas.length) throw new Error(`No se encontró a la persona activa con RFC ${rfc} en saf`);
      await this.saf.query(
        `UPDATE s_usuario SET id_Dependencia = :dep, id_Direccion = :dir, id_Departamento = :depto, updated_at = NOW()
         WHERE id_Usuario = :id`,
        { replacements: { dep: t.dependenciaId, dir: t.direccionId, depto: t.departamentoId, id: filas[0].id_Usuario }, transaction: tx },
      );
      return { idUsuario: Number(filas[0].id_Usuario) };
    });
  }

  async registrarAlta(a: AltaSaf): Promise<ResultadoSaf> {
    const rfc = a.rfc.trim().toUpperCase();
    // Mismo formato que el resto de s_users: hash bcrypt con prefijo $2y$ (compatible con la app original).
    const hash = (await bcrypt.hash(rfc, 10)).replace(/^\$2[ab]\$/, '$2y$');

    const curp = a.curp.trim().toUpperCase();
    // Defensa: aunque la alta se validó al capturarla, saf pudo cambiar desde entonces.
    if (curp.slice(0, 10) !== rfc) {
      throw new Error(`El RFC (${rfc}) no coincide con los primeros 10 caracteres de la CURP (${curp.slice(0, 10)})`);
    }

    return this.saf.transaction(async (t) => {
      const existente = await this.saf.query<{ id_Usuario: number; curp: string | null }>(
        'SELECT id_Usuario, curp FROM s_usuario WHERE N_Usuario = :rfc LIMIT 1',
        { replacements: { rfc }, type: QueryTypes.SELECT, transaction: t },
      );
      if (existente.length) {
        if (existente[0].curp && existente[0].curp.toUpperCase() !== curp) {
          throw new Error(`El RFC ${rfc} ya existe en saf con otra CURP (${existente[0].curp})`);
        }
        await this.registrarAcceso(rfc, a.nombre, hash, t);
        return { estado: 'existente' as const, idUsuario: existente[0].id_Usuario };
      }
      const curpUsada = await this.saf.query<{ N_Usuario: string }>(
        'SELECT N_Usuario FROM s_usuario WHERE curp = :curp LIMIT 1',
        { replacements: { curp }, type: QueryTypes.SELECT, transaction: t },
      );
      if (curpUsada.length) throw new Error(`La CURP ${curp} ya existe en saf con otro RFC (${curpUsada[0].N_Usuario})`);

      const [idUsuario] = await this.saf.query(
        `INSERT INTO s_usuario
           (N_Usuario, id_Dependencia, id_Direccion, id_Departamento, Nombre, A_Paterno, A_Materno, Contrasena,
            Estado, Puesto, f_ingreso, curp, n_reloj, sindicalizado, s_b, created_at, updated_at)
         VALUES
           (:rfc, :dep, :dir, :depto, :nombre, :paterno, :materno, :rfc,
            1, :puesto, :ingreso, :curp, '', 'NO', '0', NOW(), NOW())`,
        {
          replacements: {
            rfc,
            dep: a.dependenciaId,
            dir: a.direccionId,
            depto: a.departamentoId,
            nombre: a.nombre,
            paterno: a.primerApellido,
            materno: a.segundoApellido,
            puesto: a.puesto,
            ingreso: a.fechaIngreso,
            curp,
          },
          type: QueryTypes.INSERT,
          transaction: t,
        },
      );

      // s_users comparte el id con s_usuario (id = id_user), como en los registros existentes.
      await this.saf.query(
        `INSERT INTO s_users (id, username, password, Level, rango, pass, id_user)
         VALUES (:id, :rfc, :hash, '0', 4, 0, :id)`,
        { replacements: { id: idUsuario, rfc, hash }, type: QueryTypes.INSERT, transaction: t },
      );
      await this.registrarAcceso(rfc, a.nombre, hash, t);
      return { estado: 'creado' as const, idUsuario: Number(idUsuario) };
    });
  }

  /** users_safs es la tabla con la que se inicia sesión (rfc + bcrypt); si el RFC ya tiene acceso no se toca. */
  private async registrarAcceso(rfc: string, nombre: string, hash: string, t: Transaction): Promise<void> {
    await this.saf.query(
      `INSERT INTO users_safs (name, email, rfc, password, cambio_contrasena, created_at, updated_at)
       SELECT :nombre, '', :rfc, :hash, 0, NOW(), NOW() FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM users_safs WHERE rfc = :rfc)`,
      { replacements: { rfc, nombre, hash }, type: QueryTypes.INSERT, transaction: t },
    );
  }
}
