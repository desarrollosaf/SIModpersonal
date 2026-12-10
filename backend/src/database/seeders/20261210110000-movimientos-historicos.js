'use strict';

/**
 * Carga el histórico de movimientos del sistema anterior (Excel MOV-PER) en movimientos y
 * movimiento_percepciones, con origen = 'HISTORICO'. Los datos son personales y NO viajan en el
 * repositorio: se leen de src/excel/MOV-PER-021226.xlsx, o de la ruta en HISTORICO_XLSX.
 *
 * Requisitos, en este orden: migraciones, seeders de catálogos (tipos, puestos y subtipo ACON) y la base
 * saf con t_departamento (para ligar las adscripciones). Es repetible: los folios que ya existen se omiten.
 * No corrige datos: lo inválido queda vacío y se reporta en reporte-importacion.csv junto al archivo.
 *
 *   npx sequelize-cli db:seed --seed 20261210110000-movimientos-historicos.js
 * Solo reporta, sin escribir: node scripts/importar-historico.js <archivo.xlsx>
 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');

const conexion = (p) => mysql.createConnection({
  host: process.env[`${p}HOST`], port: Number(process.env[`${p}PORT`]), user: process.env[`${p}USERNAME`],
  password: process.env[`${p}PASSWORD`], database: process.env[`${p}DATABASE`],
});

const texto = (v, max) => {
  const t = String(v ?? '').trim();
  return t && t !== '?' ? t.slice(0, max) : null;
};
const entero = (v) => (/^\d+$/.test(String(v ?? '').trim()) ? Number(v) : null);
const fecha = (v) => {
  if (typeof v !== 'number') return null;
  const f = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
  return f.getUTCFullYear() >= 1900 && f.getUTCFullYear() <= 2100 ? f.toISOString().slice(0, 10) : null;
};
// Excel guarda la hora como fracción del día (0.375 = 9:00).
const hora = (v) => {
  if (typeof v !== 'number' || v <= 0 || v >= 1) return null;
  const min = Math.round(v * 1440);
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
};

async function importar({ archivo, aplicar }) {
  if (!fs.existsSync(archivo)) throw new Error(`No existe el archivo ${archivo} (ver HISTORICO_XLSX)`);
  const libro = XLSX.readFile(archivo);
  const filas = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, raw: true, defval: '' }).slice(1);

  const db = await conexion('DB_');
  const saf = await conexion('DB_EXTERNAL_');
  const [subtipos] = await db.query('SELECT id, tipo, clave FROM cat_subtipos_movimiento');
  const [puestos] = await db.query('SELECT id, clave FROM cat_puestos');
  const [deptos] = await saf.query('SELECT id_Departamento, id_Direccion, id_Dependencia, c_presup FROM t_departamento');
  const [existentes] = await db.query('SELECT folio FROM movimientos');
  const subtipoPor = new Map(subtipos.map((s) => [`${s.tipo}${s.clave}`, s.id]));
  const puestoPor = new Map(puestos.map((p) => [String(p.clave), p.id]));
  // Solo se liga la adscripción si la clave presupuestal identifica a un único departamento.
  const deptoPor = new Map();
  for (const d of deptos) {
    const k = String(d.c_presup);
    deptoPor.set(k, deptoPor.has(k) ? null : d);
  }
  const yaEstan = new Set(existentes.map((r) => r.folio));

  const avisos = [];
  const cuenta = {};
  const avisar = (folio, motivo) => {
    avisos.push(`${folio},${motivo}`);
    cuenta[motivo] = (cuenta[motivo] ?? 0) + 1;
  };
  const registros = [];
  let omitidasPorExistir = 0;

  filas.forEach((c, i) => {
    const folio = String(c[0]).trim().padStart(6, '0');
    const fecMov = fecha(c[1]);
    if (!/^\d{6}$/.test(folio) || !fecMov) return avisar(`fila ${i + 2}`, 'fila omitida: sin folio o fecha');
    if (yaEstan.has(folio)) return omitidasPorExistir++;
    yaEstan.add(folio);

    const tip = String(c[3]).trim().toUpperCase().replace('É', 'E');
    const tipoMov = tip.slice(0, 1);
    const subtipoMov = tip.slice(1, 4);
    const subtipoId = subtipoPor.get(`${tipoMov}${subtipoMov}`) ?? null;
    if (!subtipoId) avisar(folio, 'sin tipo de movimiento');

    let curp = String(c[4]).trim().toUpperCase().slice(0, 18);
    if (curp.length < 10) {
      curp = '';
      avisar(folio, 'sin CURP');
    } else if (curp.length < 18) avisar(folio, 'CURP incompleta');

    const rfcCompleto = texto(c[5], 13)?.toUpperCase() ?? null;
    const rfc = rfcCompleto && rfcCompleto.length === 13 ? rfcCompleto.slice(0, 10) : rfcCompleto;
    const homoclave = rfcCompleto && rfcCompleto.length === 13 ? rfcCompleto.slice(10) : null;
    const nombre = texto(c[6], 60) ?? '';
    if (!nombre) avisar(folio, 'sin nombre');

    const adsAnt = entero(c[8]) || null;
    const adsAct = entero(c[9]) || null;
    const act = deptoPor.get(String(adsAct)) ?? null;
    const ant = deptoPor.get(String(adsAnt)) ?? null;
    if (adsAct && !act) avisar(folio, 'adscripción actual sin departamento (se guarda la clave)');

    const puestoClave = texto(c[11], 10);
    const puestoId = puestoPor.get(puestoClave) ?? null;
    if (puestoClave && !puestoId) avisar(folio, 'puesto fuera del catálogo (se guarda la clave)');

    const fTerm = fecha(c[14]);
    if (typeof c[14] === 'number' && !fTerm) avisar(folio, 'fecha de término imposible (queda vacía)');

    const percepciones = [];
    for (let k = 21; k <= 33; k += 2) {
      const cve = entero(c[k]);
      if (cve) percepciones.push([cve, Math.round((Number(c[k + 1]) || 0) * 100) / 100]);
    }
    // F = femenino y M = masculino en el sistema anterior; aquí se usa H / M como en la CURP.
    const sexo = { F: 'M', M: 'H' }[String(c[7]).trim().toUpperCase()] ?? null;

    registros.push({
      fila: {
        origen: 'HISTORICO', estatus: 1, folio, fec_mov: fecMov, no_qna: entero(c[2]) ?? 0,
        tipo_mov: tipoMov, subtipo_mov: subtipoMov, subtipo_movimiento_id: subtipoId,
        curp, rfc, homoclave, nombre, sexo, ads_ant: adsAnt, ads_act: adsAct,
        dependencia_id: act?.id_Dependencia ?? null, direccion_id: act?.id_Direccion ?? null, departamento_id: act?.id_Departamento ?? null,
        dependencia_ant_id: ant?.id_Dependencia ?? null, direccion_ant_id: ant?.id_Direccion ?? null, departamento_ant_id: ant?.id_Departamento ?? null,
        reemp: texto(c[10], 60), puesto_id: puestoId, puesto_clave_origen: puestoClave, rango: entero(c[12]),
        f_alta: fecha(c[13]), f_term: fTerm, horario: texto(c[15], 1), h_mat: hora(c[16]), h_ves: hora(c[17]),
        tarj: entero(c[18]), tip_con: texto(c[19], 1), tipo_nomina: texto(c[20], 1) ?? '', cta_ban: texto(c[35], 20),
        docum_ok: String(c[36]).trim().toUpperCase() === 'S' ? 'S' : 'N', obs: texto(c[37], 250),
        creado_por: 'IMPORTACION',
      },
      percepciones,
    });
  });

  // El orden por fecha hace que el id mayor sea siempre el movimiento más reciente.
  registros.sort((a, b) => a.fila.fec_mov.localeCompare(b.fila.fec_mov) || a.fila.folio.localeCompare(b.fila.folio));

  console.log(`Filas leídas: ${filas.length} | por cargar: ${registros.length} | ya existían: ${omitidasPorExistir}`);
  console.log(`Percepciones: ${registros.reduce((s, r) => s + r.percepciones.length, 0)} | con observaciones: ${registros.filter((r) => r.fila.obs).length}`);
  console.table(cuenta);
  const reporte = path.join(path.dirname(archivo), 'reporte-importacion.csv');
  fs.writeFileSync(reporte, `folio,aviso\n${avisos.join('\n')}\n`);
  console.log(`Detalle de avisos: ${reporte}`);

  if (aplicar && registros.length) {
    const columnas = Object.keys(registros[0].fila);
    await db.beginTransaction();
    try {
      for (let i = 0; i < registros.length; i += 1000) {
        const lote = registros.slice(i, i + 1000);
        await db.query(`INSERT INTO movimientos (${columnas.join(',')}) VALUES ?`, [lote.map((r) => columnas.map((k) => r.fila[k]))]);
        const [ids] = await db.query('SELECT id, folio FROM movimientos WHERE folio IN (?)', [lote.map((r) => r.fila.folio)]);
        const idPor = new Map(ids.map((r) => [r.folio, r.id]));
        const percepciones = lote.flatMap((r) => r.percepciones.map(([cve, importe], n) => [idPor.get(r.fila.folio), n + 1, cve, importe]));
        if (percepciones.length) {
          await db.query('INSERT INTO movimiento_percepciones (movimiento_id, orden, cve, importe) VALUES ?', [percepciones]);
        }
      }
      await db.commit();
      console.log('CARGA APLICADA');
    } catch (error) {
      await db.rollback();
      throw error;
    }
  } else console.log('Modo prueba: no se escribió nada.');
  await db.end();
  await saf.end();
}

module.exports = {
  importar,

  async up() {
    // Busca el archivo en HISTORICO_XLSX, src/excel o src/cat_ant (en ese orden)
    const candidatos = [process.env.HISTORICO_XLSX, 'src/excel/MOV-PER-021226.xlsx', 'src/cat_ant/MOV-PER-021226.xlsx']
      .filter(Boolean).map((r) => path.resolve(r));
    const archivo = candidatos.find((r) => fs.existsSync(r)) ?? candidatos[0];
    await importar({ archivo, aplicar: true });
  },

  async down() {
    const db = await conexion('DB_');
    try {
      await db.query("DELETE FROM movimientos WHERE origen = 'HISTORICO'");
    } finally {
      await db.end();
    }
  },
};
