/**
 * Carga CATA-ADSC, EMPLEADO y PAG-DES (src/cat_ant) en cat_adscripciones, empleados y pagos_descuentos.
 * Solo carga si las tres tablas están vacías. Sin --aplicar hace la carga y la deshace (prueba).
 *   node scripts/importar-nomina.js [--aplicar]
 */
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');

const hoja = (archivo) => {
  const libro = XLSX.readFile(`src/cat_ant/${archivo}.xlsx`);
  return XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: '', raw: true });
};
const texto = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
const fecha = (v) => (typeof v === 'number' && v > 0 ? new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000).toISOString().slice(0, 10) : null);

(async () => {
  const e = process.env;
  const db = await mysql.createConnection({ host: e.DB_HOST, port: Number(e.DB_PORT), user: e.DB_USERNAME, password: e.DB_PASSWORD, database: e.DB_DATABASE });
  for (const t of ['cat_adscripciones', 'empleados', 'pagos_descuentos']) {
    const [[{ n }]] = await db.query(`SELECT COUNT(*) n FROM ${t}`);
    if (n) throw new Error(`${t} ya tiene ${n} registros; no se carga nada`);
  }
  const insertar = async (tabla, columnas, filas) => {
    for (let i = 0; i < filas.length; i += 2000) await db.query(`INSERT INTO ${tabla} (${columnas}) VALUES ?`, [filas.slice(i, i + 2000)]);
  };

  const adsc = new Map(hoja('CATA-ADSC-031226').slice(1).filter((f) => Number(f[0])).map((f) => [Number(f[0]), texto(f[1])]));
  const [puestos] = await db.query('SELECT id, clave FROM cat_puestos ORDER BY activo, id DESC');
  const puestoPor = new Map(puestos.map((p) => [String(p.clave).toUpperCase(), p.id]));

  await db.beginTransaction();
  await insertar('cat_adscripciones', 'id, descripcion', [...adsc].map(([id, d]) => [id, d.slice(0, 60)]));

  // EMPLEADO tiene dos renglones de encabezado.
  const vistos = new Set();
  const empleados = [];
  let sinPuesto = 0;
  let sinAdsc = 0;
  let conBaja = 0;
  for (const f of hoja('EMPLEADO-041226').slice(2)) {
    const curp = texto(f[0]).toUpperCase();
    if (curp.length !== 18 || vistos.has(curp)) continue;
    vistos.add(curp);
    const puesto = puestoPor.get(texto(f[5]).toUpperCase()) ?? null;
    const ads = adsc.has(Number(f[6])) ? Number(f[6]) : null;
    if (!puesto) sinPuesto++;
    if (!ads) sinAdsc++;
    if (fecha(f[23])) conBaja++;
    empleados.push([curp, texto(f[1]).toUpperCase() || null, texto(f[2]).toUpperCase(), ads, puesto, Number(f[7]) || null,
      texto(f[4]).slice(0, 1) || null, fecha(f[14]), texto(f[12]) || null, typeof f[17] === 'number' ? f[17] : null]);
  }
  await insertar('empleados', 'curp, rfc, nombre, adscripcion_id, puesto_id, rango, tipo_nomina, f_alta, cta_ban, tot_per', empleados);

  const [ids] = await db.query('SELECT id, curp FROM empleados');
  const idPor = new Map(ids.map((f) => [f.curp, f.id]));
  const pagos = [];
  let omitidos = 0;
  for (const f of hoja('PAG-DES-041226').slice(1)) {
    const curp = texto(f[0]).toUpperCase();
    if (!idPor.has(curp) || typeof f[1] !== 'number' || typeof f[2] !== 'number') {
      omitidos++;
      continue;
    }
    pagos.push([idPor.get(curp), curp, f[1], texto(f[3]).slice(0, 1), f[2]]);
  }
  await insertar('pagos_descuentos', 'empleado_id, curp, cve, t_m, imp', pagos);

  const aplicar = process.argv.includes('--aplicar');
  await db.query(aplicar ? 'COMMIT' : 'ROLLBACK');
  console.log({ aplicado: aplicar, adscripciones: adsc.size, empleados: empleados.length, sinPuesto, sinAdsc, conFechaBaja: conBaja, pagos: pagos.length, pagosOmitidos: omitidos });
  await db.end();
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
