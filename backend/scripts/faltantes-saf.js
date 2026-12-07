/**
 * Personas del padrón unificado (activos + histórico de movimientos) que no están en s_usuario según un dump
 * de saf, comparando por CURP y RFC (N_Usuario). No toca ninguna base de datos.
 *   node scripts/faltantes-saf.js <dump.sql>     (lee y escribe en src/excel/)
 */
const fs = require('fs');
const XLSX = require('xlsx');

const DIR = 'src/excel/';
const dump = fs.readFileSync(DIR + process.argv[2], 'utf8');

/** Filas de todos los INSERT de una tabla (lee cadenas con comillas y escapes de mysqldump / DBeaver). */
function filasDe(tabla) {
  const definicion = dump.slice(dump.indexOf(`CREATE TABLE \`${tabla}\``));
  const columnas = [...definicion.slice(0, definicion.indexOf(';')).matchAll(/^\s+`([^`]+)` /gm)].map((m) => m[1]);
  const filas = [];
  const inicio = new RegExp(`INSERT INTO (?:\`?\\w+\`?\\.)?\`?${tabla}\`?\\s*(\\([^)]*\\))?\\s*VALUES`, 'g');
  for (let m = inicio.exec(dump); m; m = inicio.exec(dump)) {
    const cols = m[1] ? m[1].slice(1, -1).split(',').map((c) => c.replace(/[`\s]/g, '')) : columnas;
    let i = inicio.lastIndex;
    let fila = null;
    let valor = '';
    let cadena = false;
    for (; i < dump.length; i++) {
      const c = dump[i];
      if (cadena) {
        if (c === '\\') valor += dump[++i];
        else if (c === "'" && dump[i + 1] === "'") valor += dump[++i];
        else if (c === "'") cadena = false;
        else valor += c;
      } else if (c === "'") {
        cadena = true;
        valor = '';
      } else if (c === '(' && !fila) {
        fila = [];
        valor = '';
      } else if ((c === ',' || c === ')') && fila) {
        fila.push(valor.trim() === 'NULL' ? '' : valor.trim());
        valor = '';
        if (c === ')') {
          filas.push(Object.fromEntries(cols.map((k, n) => [k, fila[n]])));
          fila = null;
        }
      } else if (c === ';' && !fila) break;
      else if (fila) valor += c;
    }
    inicio.lastIndex = i;
  }
  return filas;
}

const usuarios = filasDe('s_usuario');
const limpio = (v) => {
  const t = String(v ?? '').trim().toUpperCase();
  return t === '0' || t === 'NULL' ? '' : t;
};
const nombreNormal = (t) => t.toUpperCase().replace(/Ñ/g, '\u0001').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\u0001/g, 'Ñ')
  .split(/\s+/).filter((p) => p && p !== '0' && p !== 'NULL').sort().join(' ');

// CURP y RFC comparten sus 10 primeros caracteres: una persona registrada con cualquiera de los dos cuenta.
const registrados = new Set();
const nombresRegistrados = new Set();
for (const u of usuarios) {
  for (const v of [limpio(u.curp), limpio(u.N_Usuario)]) if (v.length >= 10) registrados.add(v.slice(0, 10));
  const partes = new Set(`${u.Nombre} ${u.A_Paterno} ${u.A_Materno}`.toUpperCase().split(/\s+/));
  nombresRegistrados.add(nombreNormal([...partes].join(' ')));
}

const libro = XLSX.readFile(DIR + 'PADRON-UNIFICADO.xlsx');
const [encabezado, ...personas] = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: 0, raw: true });
const col = Object.fromEntries(encabezado.map((h, i) => [h, i]));
const usados = new Set();
const completas = [];
const sinRfc = [];
const cuenta = { yaRegistradas: 0, repetidasEnElArchivo: 0, mismoNombreQueUnRegistrado: 0 };
const homonimos = [];
for (const f of personas) {
  const llaves = [limpio(f[col.CURP]), limpio(f[col['R.F.C.']])].filter((v) => v.length >= 10).map((v) => v.slice(0, 10));
  if (llaves.some((k) => registrados.has(k))) {
    cuenta.yaRegistradas++;
    continue;
  }
  if (llaves.some((k) => usados.has(k))) {
    cuenta.repetidasEnElArchivo++;
    continue;
  }
  llaves.forEach((k) => usados.add(k));
  // Sin RFC no hay N_Usuario: van aparte para completarlos antes de cargar.
  (limpio(f[col['R.F.C.']]) ? completas : sinRfc).push(f);
  if (nombresRegistrados.has(nombreNormal(`${f[col['NOMBRE(S)']]} ${f[col['APELLIDO PATERNO']]} ${f[col['APELLIDO MATERNO']]}`))) {
    cuenta.mismoNombreQueUnRegistrado++;
    homonimos.push(f);
  }
}

const fecha = (v) => {
  if (typeof v !== 'number' || !v) return v;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
};
const celda = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
// Misma estructura del padrón: sin la columna ESTATUS.
const ancho = col.ESTATUS;
const escribir = (archivo, lista) => fs.writeFileSync(
  DIR + archivo,
  `﻿${[encabezado, ...lista].map((f, i) => f.slice(0, ancho).map((v, c) => celda(i && c === col['F-ALTA'] ? fecha(v) : v)).join(',')).join('\r\n')}\r\n`,
);
escribir('FALTANTES-SAF.csv', completas);
escribir('FALTANTES-SAF-SIN-RFC.csv', sinRfc);
escribir('FALTANTES-SAF-REVISAR-NOMBRE.csv', homonimos);

const por = (lista, estatus) => lista.filter((f) => f[col.ESTATUS] === estatus).length;
console.log({
  usuariosEnElDump: usuarios.length, conCurp: usuarios.filter((u) => limpio(u.curp).length >= 10).length,
  personasComparadas: personas.length, ...cuenta,
  faltantesConRfc: completas.length, deEllasActivas: por(completas, 'ACTIVO'),
  faltantesSinRfc: sinRfc.length, sinRfcConCurp: sinRfc.filter((f) => limpio(f[col.CURP]).length >= 10).length, sinRfcActivas: por(sinRfc, 'ACTIVO'),
  faltantesSinCurp: completas.filter((f) => !limpio(f[col.CURP])).length,
});
