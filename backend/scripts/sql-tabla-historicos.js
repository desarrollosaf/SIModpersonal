/**
 * Convierte los SQL de usuarios históricos para que carguen en la tabla alterna s_usuario_historicos
 * (misma estructura que s_usuario), sin escribir en s_usuario. Solo prueba en una tabla temporal.
 *   node scripts/sql-tabla-historicos.js   (después de sql-usuarios-historicos.js)
 */
const fs = require('fs');
const mysql = require('mysql2/promise');

const DIR = 'src/excel/';
const TABLA = 's_usuario_historicos';
const e = process.env;

(async () => {
  const sentencias = ['s_usuario-historicos.sql', 's_usuario-historicos-sin-departamento.sql']
    .flatMap((a) => fs.readFileSync(DIR + a, 'utf8').split('\n').filter((l) => l.startsWith('INSERT INTO s_usuario ')))
    // Se omite a quien ya esté en s_usuario (solo lectura) o en la tabla alterna.
    .map((l) => l.replace('INSERT INTO s_usuario ', `INSERT INTO ${TABLA} `)
      .replace(/ WHERE NOT EXISTS \(SELECT 1 FROM s_usuario WHERE N_Usuario = ('[^']*')\);$/,
        ` WHERE NOT EXISTS (SELECT 1 FROM s_usuario WHERE N_Usuario = $1) AND NOT EXISTS (SELECT 1 FROM ${TABLA} WHERE N_Usuario = $1);`));

  fs.writeFileSync(`${DIR}${TABLA}.sql`, [
    `-- Tabla alterna con ${sentencias.length} usuarios históricos. No modifica s_usuario.`,
    'SET NAMES utf8mb4;',
    `CREATE TABLE IF NOT EXISTS ${TABLA} LIKE s_usuario;`,
    'START TRANSACTION;',
    ...sentencias,
    'COMMIT;',
    '',
  ].join('\n'));

  const saf = await mysql.createConnection({
    host: e.DB_EXTERNAL_HOST, port: Number(e.DB_EXTERNAL_PORT), user: e.DB_EXTERNAL_USERNAME,
    password: e.DB_EXTERNAL_PASSWORD, database: e.DB_EXTERNAL_DATABASE,
  });
  await saf.query('CREATE TEMPORARY TABLE prueba_historicos LIKE s_usuario');
  let insertadas = 0;
  const errores = {};
  for (const s of sentencias) {
    try {
      const [r] = await saf.query(s.replace(`INSERT INTO ${TABLA} `, 'INSERT INTO prueba_historicos ').replace(/ WHERE NOT EXISTS .*;$/, ';'));
      insertadas += r.affectedRows;
    } catch (error) {
      errores[error.code] = (errores[error.code] ?? 0) + 1;
    }
  }
  console.log({ sentencias: sentencias.length, conFiltro: sentencias.filter((s) => s.includes(`FROM ${TABLA} WHERE`)).length, insertadas, errores });
  await saf.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
