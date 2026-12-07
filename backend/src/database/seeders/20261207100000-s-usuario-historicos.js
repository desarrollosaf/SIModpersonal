'use strict';

/**
 * Registra en saf.s_usuario_historicos (tabla alterna, misma estructura que s_usuario) a las personas que
 * están en el histórico de movimientos y no en s_usuario. NO escribe en s_usuario: solo la lee.
 *
 * Los datos no viajan en el repositorio (son personales): se leen de un CSV con la estructura del padrón,
 * por defecto src/excel/FALTANTES-SAF.csv (UTF-8, ver scripts/faltantes-saf.js), o el de HISTORICOS_CSV.
 * Se conecta a saf con DB_EXTERNAL_* y se puede ejecutar varias veces: omite a quien ya esté en s_usuario
 * o en la tabla alterna. Todos quedan inactivos (Estado = 0).
 *
 *   npx sequelize-cli db:seed --seed 20261207100000-s-usuario-historicos.js
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');

const TABLA = process.env.HISTORICOS_TABLA || 's_usuario_historicos';
const ARCHIVO = path.resolve(process.env.HISTORICOS_CSV || 'src/excel/FALTANTES-SAF.csv');

const conectar = () =>
  mysql.createConnection({
    host: process.env.DB_EXTERNAL_HOST,
    port: Number(process.env.DB_EXTERNAL_PORT ?? 3306),
    user: process.env.DB_EXTERNAL_USERNAME,
    password: process.env.DB_EXTERNAL_PASSWORD,
    database: process.env.DB_EXTERNAL_DATABASE,
  });

/** Filas del CSV sin el encabezado (columnas del padrón: 3 = c_presup, 11 = RFC, 12 = CURP, 10 = F-ALTA ...). */
function leerFilas() {
  if (!fs.existsSync(ARCHIVO)) throw new Error(`No existe el archivo ${ARCHIVO} (ver HISTORICOS_CSV)`);
  const libro = XLSX.read(fs.readFileSync(ARCHIVO, 'utf8').replace(/^﻿/, ''), { type: 'string', raw: true });
  return XLSX.utils
    .sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: '' })
    .slice(1)
    .filter((f) => String(f[11]).trim().length >= 10);
}

// "0" es el marcador de dato vacío del padrón: en nombres, CURP y puesto queda vacío.
const valor = (v) => (String(v).trim() === '0' ? '' : String(v).trim().toUpperCase());

module.exports = {
  async up() {
    const filas = leerFilas();
    const saf = await conectar();
    try {
      await saf.query(`CREATE TABLE IF NOT EXISTS ${TABLA} LIKE s_usuario`);
      // Igual que la carga de usuarios: el primer departamento activo con esa clave presupuestal.
      const [deptos] = await saf.query(
        'SELECT c_presup, id_Dependencia, id_Direccion, id_Departamento FROM t_departamento WHERE Estado = 1 ORDER BY id_Departamento',
      );
      const deptoPor = new Map();
      for (const d of deptos) if (!deptoPor.has(String(d.c_presup))) deptoPor.set(String(d.c_presup), d);

      let insertadas = 0;
      await saf.beginTransaction();
      for (const f of filas) {
        const d = deptoPor.get(String(f[3]));
        const [paterno, materno, nombres] = [valor(f[4]), valor(f[5]), valor(f[6])];
        const [dia, mes, anio] = String(f[10]).split('/');
        const rfc = String(f[11]).trim();
        const datos = {
          N_Usuario: rfc,
          id_Dependencia: d?.id_Dependencia ?? null,
          id_Direccion: d?.id_Direccion ?? null,
          id_Departamento: d?.id_Departamento ?? null,
          Nombre: [paterno, materno, nombres].filter(Boolean).join(' '),
          A_Paterno: paterno,
          A_Materno: materno,
          curp: valor(f[12]),
          Contrasena: rfc,
          Estado: 0,
          Puesto: valor(f[7]),
          f_ingreso: `${anio}-${mes}-${dia}`,
          grado_estudios: f[13],
          n_reloj: f[14],
          sindicalizado: f[15],
          s_b: f[16],
        };
        const columnas = Object.keys(datos);
        const [r] = await saf.query(
          `INSERT INTO ${TABLA} (${columnas.join(', ')}, created_at, updated_at)
           SELECT ${columnas.map(() => '?').join(', ')}, NOW(), NOW() FROM DUAL
           WHERE NOT EXISTS (SELECT 1 FROM s_usuario WHERE N_Usuario = ?)
             AND NOT EXISTS (SELECT 1 FROM ${TABLA} WHERE N_Usuario = ?)`,
          [...Object.values(datos), rfc, rfc],
        );
        insertadas += r.affectedRows;
      }
      await saf.commit();
      console.log(`${TABLA}: ${insertadas} personas registradas (${filas.length - insertadas} ya existían). s_usuario no se modificó.`);
    } catch (error) {
      await saf.rollback();
      throw error;
    } finally {
      await saf.end();
    }
  },

  /** Quita solo a las personas del archivo y borra la tabla alterna si queda vacía. */
  async down() {
    const filas = leerFilas();
    const saf = await conectar();
    try {
      for (let i = 0; i < filas.length; i += 500) {
        await saf.query(`DELETE FROM ${TABLA} WHERE N_Usuario IN (?)`, [filas.slice(i, i + 500).map((f) => String(f[11]).trim())]);
      }
      const [[{ n }]] = await saf.query(`SELECT COUNT(*) n FROM ${TABLA}`);
      if (n === 0) await saf.query(`DROP TABLE ${TABLA}`);
    } finally {
      await saf.end();
    }
  },
};
