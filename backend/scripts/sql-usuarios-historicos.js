/**
 * Genera el SQL para dar de alta en saf.s_usuario, como INACTIVOS (Estado = 0), a las personas de
 * FALTANTES-SAF.csv, con el mismo llenado de columnas que la carga de CargaSPController. No ejecuta nada
 * sobre las tablas reales: solo prueba las sentencias en una tabla temporal.
 *   node scripts/sql-usuarios-historicos.js
 */
const fs = require('fs');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');

const DIR = 'src/excel/';
const e = process.env;

(async () => {
  const saf = await mysql.createConnection({
    host: e.DB_EXTERNAL_HOST, port: Number(e.DB_EXTERNAL_PORT), user: e.DB_EXTERNAL_USERNAME,
    password: e.DB_EXTERNAL_PASSWORD, database: e.DB_EXTERNAL_DATABASE,
  });
  const csv = XLSX.read(fs.readFileSync(`${DIR}FALTANTES-SAF.csv`, 'utf8').slice(1), { type: 'string', raw: true });
  const filas = XLSX.utils.sheet_to_json(csv.Sheets.Sheet1, { header: 1, defval: '' }).slice(1);
  // Igual que la carga: el departamento activo con esa clave presupuestal (el primero).
  const [deptos] = await saf.query('SELECT c_presup, id_Dependencia, id_Direccion, id_Departamento FROM t_departamento WHERE Estado = 1 ORDER BY id_Departamento');
  const deptoPor = new Map();
  for (const d of deptos) if (!deptoPor.has(String(d.c_presup))) deptoPor.set(String(d.c_presup), d);

  const valor = (v) => (v === '0' ? '' : v.trim().toUpperCase());
  const sentencia = (f, d) => {
    const [paterno, materno, nombres] = [valor(f[4]), valor(f[5]), valor(f[6])];
    const [dia, mes, anio] = f[10].split('/');
    const datos = {
      N_Usuario: f[11],
      id_Dependencia: d?.id_Dependencia ?? null,
      id_Direccion: d?.id_Direccion ?? null,
      id_Departamento: d?.id_Departamento ?? null,
      Nombre: [paterno, materno, nombres].filter(Boolean).join(' '),
      A_Paterno: paterno,
      A_Materno: materno,
      curp: valor(f[12]),
      Contrasena: f[11],
      Estado: 0,
      Puesto: valor(f[7]),
      f_ingreso: `${anio}-${mes}-${dia}`,
      grado_estudios: f[13],
      n_reloj: f[14],
      sindicalizado: f[15],
      s_b: f[16],
    };
    // NOT EXISTS: se puede ejecutar más de una vez sin duplicar usuarios.
    return `INSERT INTO s_usuario (${Object.keys(datos).join(', ')}, created_at, updated_at) SELECT ${Object.values(datos).map((v) => saf.escape(v)).join(', ')}, NOW(), NOW() FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM s_usuario WHERE N_Usuario = ${saf.escape(f[11])});`;
  };

  const conDepto = [];
  const sinDepto = [];
  for (const f of filas) {
    const d = deptoPor.get(f[3]);
    (d ? conDepto : sinDepto).push(sentencia(f, d));
  }
  const escribir = (archivo, titulo, lista) => fs.writeFileSync(DIR + archivo, `-- ${titulo}\n-- Todos quedan INACTIVOS (Estado = 0). Respalda s_usuario antes de ejecutarlo.\nSET NAMES utf8mb4;\nSTART TRANSACTION;\n${lista.join('\n')}\nCOMMIT;\n`);
  escribir('s_usuario-historicos.sql', `${conDepto.length} personas con departamento activo`, conDepto);
  escribir('s_usuario-historicos-sin-departamento.sql', `${sinDepto.length} personas sin departamento activo (adscripción vacía)`, sinDepto);

  // Prueba en una tabla temporal: valida las sentencias sin tocar s_usuario.
  await saf.query('CREATE TEMPORARY TABLE prueba_usuarios LIKE s_usuario');
  const errores = {};
  let insertadas = 0;
  for (const s of [...conDepto, ...sinDepto]) {
    try {
      const [r] = await saf.query(s.replace('INSERT INTO s_usuario', 'INSERT INTO prueba_usuarios').replace(/ WHERE NOT EXISTS .*;$/, ';'));
      insertadas += r.affectedRows;
    } catch (error) {
      errores[error.code] = (errores[error.code] ?? 0) + 1;
    }
  }
  console.log({ conDepartamento: conDepto.length, sinDepartamento: sinDepto.length, insertadasEnPrueba: insertadas, errores });
  await saf.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
