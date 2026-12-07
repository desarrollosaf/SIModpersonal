/**
 * Genera un padrón (misma estructura que el de nómina) a partir del histórico de movimientos: una fila por
 * persona, sin nombre, CURP ni RFC repetidos. Lo que no se tiene queda en 0.
 * PADRON-UNIFICADO une el padrón de activos con las personas que solo están en el histórico.
 *   node scripts/generar-padron.js   (lee y escribe en src/excel/)
 */
const XLSX = require('xlsx');
const mysql = require('mysql2/promise');

const DIR = 'src/excel/';
const hoja = (archivo) => {
  const libro = XLSX.readFile(DIR + archivo);
  return XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]], { header: 1, defval: '', raw: true });
};
const texto = (v) => {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  return t === '?' ? '' : t;
};
const sinAcentos = (t) => t.toUpperCase().replace(/Ñ/g, '\u0001').normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\u0001/g, 'Ñ');
const PARTICULAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'SAN', 'SANTA', 'VAN', 'VON', 'MC']);

/** "PATERNO MATERNO NOMBRES" en sus tres partes; las partículas van unidas a la palabra siguiente. */
function partir(completo) {
  const p = [];
  let pendiente = '';
  for (const palabra of completo.split(' ').filter(Boolean)) {
    if (PARTICULAS.has(palabra)) pendiente += `${palabra} `;
    else {
      p.push(pendiente + palabra);
      pendiente = '';
    }
  }
  if (pendiente) p.push(pendiente.trim());
  if (p.length < 2) return ['0', '0', p[0] ?? '0'];
  if (p.length === 2) return [p[0], '0', p[1]];
  return [p[0], p[1], p.slice(2).join(' ')];
}

/** Llaves con las que se reconoce a una misma persona. */
const llavesDe = (d) => [d.curp && `id:${d.curp.slice(0, 10)}`, d.rfc && `id:${d.rfc}`, d.nombre && `n:${sinAcentos(d.nombre)}`].filter(Boolean);

(async () => {
  const [encabezado] = hoja('PADRON-271126-GME-RR-SIND-SB.xlsx');
  const padron = hoja('PADRON-271126-GME-RR-SIND-SB.xlsx').slice(1);
  const movimientos = hoja('MOV-PER-021226.xlsx').slice(1).filter((m) => /^\d{6}$/.test(String(m[0]).trim()) && typeof m[1] === 'number');
  movimientos.sort((a, b) => a[1] - b[1] || String(a[0]).localeCompare(String(b[0])));

  // 1. Misma persona = comparte CURP, RFC (10 primeros caracteres) o nombre.
  const padre = movimientos.map((_, i) => i);
  const raiz = (i) => {
    while (padre[i] !== i) i = padre[i] = padre[padre[i]];
    return i;
  };
  const visto = new Map();
  const datos = movimientos.map((m) => {
    const curp = texto(m[4]).toUpperCase();
    const rfc = texto(m[5]).toUpperCase();
    return { curp: curp.length >= 10 ? curp : '', rfc: rfc.length >= 10 ? rfc.slice(0, 10) : '', nombre: texto(m[6]).toUpperCase() };
  });
  datos.forEach((d, i) => {
    for (const k of llavesDe(d)) {
      if (visto.has(k)) padre[raiz(i)] = raiz(visto.get(k));
      else visto.set(k, i);
    }
  });
  const personas = new Map();
  movimientos.forEach((_, i) => {
    const r = raiz(i);
    if (!personas.has(r)) personas.set(r, []);
    personas.get(r).push(i);
  });

  // 2. Catálogos para traducir claves: puestos del sistema y adscripciones (padrón y, si no, saf).
  const conectar = (p) => mysql.createConnection({
    host: process.env[`${p}HOST`], port: Number(process.env[`${p}PORT`]), user: process.env[`${p}USERNAME`],
    password: process.env[`${p}PASSWORD`], database: process.env[`${p}DATABASE`],
  });
  const db = await conectar('DB_');
  const saf = await conectar('DB_EXTERNAL_');
  const [puestos] = await db.query('SELECT clave, descripcion, nivel FROM cat_puestos');
  const [deptos] = await saf.query(
    `SELECT d.c_presup, dep.Nombre dependencia, COALESCE(NULLIF(dir.nombre_completo,''), dir.Nombre) direccion,
            COALESCE(NULLIF(d.nombre_completo,''), d.Nombre) departamento
     FROM t_departamento d
     LEFT JOIN t_dependencia dep ON dep.id_Dependencia = d.id_Dependencia
     LEFT JOIN t_direccion dir ON dir.id_Direccion = d.id_Direccion`,
  );
  await db.end();
  await saf.end();
  const puestoPor = new Map(puestos.map((p) => [String(p.clave), [p.descripcion, p.nivel]]));
  for (const f of padron) if (!puestoPor.has(f[8])) puestoPor.set(f[8], [f[7], f[9]]);
  const adsPor = new Map();
  for (const d of deptos) {
    const k = Number(d.c_presup);
    adsPor.set(k, adsPor.has(k) ? null : [d.dependencia, d.direccion, d.departamento]);
  }
  for (const f of padron) adsPor.set(Number(f[3]), [f[0], f[1], f[2]]);

  // 3. Una fila por persona con su dato más reciente.
  const filas = [];
  for (const indices of personas.values()) {
    const reciente = [...indices].reverse();
    const ultimo = (obtener) => {
      for (const i of reciente) {
        const v = obtener(i);
        if (v) return v;
      }
      return '';
    };
    const curp = ultimo((i) => (datos[i].curp.length === 18 ? datos[i].curp : '')) || ultimo((i) => datos[i].curp);
    const rfc = ultimo((i) => datos[i].rfc);
    const nombre = ultimo((i) => datos[i].nombre);
    if (!curp && !rfc && !nombre) continue;
    const adsc = Number(ultimo((i) => Number(movimientos[i][9]) || 0)) || 0;
    const clave = ultimo((i) => texto(movimientos[i][11]));
    const [puesto, nivel] = puestoPor.get(clave) ?? [0, 0];
    const [dependencia, direccion, departamento] = adsPor.get(adsc) ?? [0, 0, 0];
    // Fecha de alta: la de su último movimiento de alta; si no tiene, la más antigua registrada.
    const alta = ultimo((i) => (String(movimientos[i][3]).startsWith('A') && typeof movimientos[i][13] === 'number' ? movimientos[i][13] : 0))
      || indices.map((i) => movimientos[i][13]).filter((v) => typeof v === 'number').sort((a, b) => a - b)[0] || 0;
    const [paterno, materno, nombres] = partir(nombre);
    const esBaja = String(movimientos[reciente[0]][3]).trim().toUpperCase().startsWith('B');
    filas.push({
      esBaja,
      llaves: indices.flatMap((i) => llavesDe(datos[i])),
      fila: [dependencia || 0, direccion || 0, departamento || 0, adsc, paterno, materno, nombres, puesto || 0, clave || 0, nivel || 0, alta,
        rfc || 0, curp || 0, 0, 0, 0, 0],
    });
  }
  filas.sort((a, b) => `${a.fila[4]} ${a.fila[5]} ${a.fila[6]}`.localeCompare(`${b.fila[4]} ${b.fila[5]} ${b.fila[6]}`, 'es'));

  const escribir = (archivo, lista, titulos = encabezado) => {
    const ws = XLSX.utils.aoa_to_sheet([titulos, ...lista.map((f) => f.fila)]);
    lista.forEach((f, i) => {
      const celda = ws[XLSX.utils.encode_cell({ r: i + 1, c: 10 })];
      if (celda && celda.v) celda.z = 'dd/mm/yyyy';
    });
    ws['!cols'] = [34, 45, 50, 10, 20, 20, 26, 40, 10, 7, 12, 14, 21, 26, 18, 6, 12, 11].map((wch) => ({ wch }));
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, ws, 'PADRON');
    XLSX.writeFile(libro, DIR + archivo, { compression: true });
  };
  const activos = filas.filter((f) => !f.esBaja);
  escribir('PADRON-MOV-PER-TODOS.xlsx', filas);
  escribir('PADRON-MOV-PER-SIN-BAJA.xlsx', activos);

  // 4. Unificado: los activos del padrón tal como están, más las personas del histórico que no estén en él.
  const llavesPadron = new Set(padron.flatMap((f) => llavesDe({
    curp: texto(f[12]).toUpperCase(),
    rfc: texto(f[11]).toUpperCase().slice(0, 10),
    nombre: [f[4], f[5], f[6]].map(texto).filter(Boolean).join(' ').toUpperCase(),
  })));
  const soloHistorico = filas.filter((f) => !f.llaves.some((k) => llavesPadron.has(k)));
  const unificado = [
    ...padron.map((f) => [...encabezado.map((_, c) => (texto(f[c]) === '' ? 0 : f[c])), 'ACTIVO']),
    ...soloHistorico.map((f) => [...f.fila, 'HISTORICO']),
  ].sort((a, b) => `${a[4]} ${a[5]} ${a[6]}`.localeCompare(`${b[4]} ${b[5]} ${b[6]}`, 'es'));
  escribir('PADRON-UNIFICADO.xlsx', unificado.map((fila) => ({ fila })), [...encabezado, 'ESTATUS']);
  const dobles = (obtener) => {
    const v = unificado.map(obtener).filter((x) => x && x !== '0');
    return v.length - new Set(v).size;
  };
  console.log('unificado', {
    total: unificado.length, activos: padron.length, soloHistorico: soloHistorico.length,
    repetidos: {
      nombre: dobles((f) => sinAcentos([f[4], f[5], f[6]].map(texto).filter((x) => x !== '0').join(' '))),
      curp: dobles((f) => String(f[12])), rfc: dobles((f) => String(f[11])),
    },
  });

  // 5. Verificación y resumen (sin datos personales).
  const repetidos = (c) => {
    const v = filas.map((f) => (c === 'n' ? sinAcentos(`${f.fila[4]} ${f.fila[5]} ${f.fila[6]}`.replace(/(^| )0(?= |$)/g, '')) : String(f.fila[c]).slice(0, c === 12 ? 18 : 10)))
      .filter((x) => x && x !== '0');
    return v.length - new Set(v).size;
  };
  const enCero = Object.fromEntries(encabezado.map((h, c) => [h, filas.filter((f) => f.fila[c] === 0 || f.fila[c] === '0').length]));
  const delPadron = new Set(padron.map((f) => String(f[12]).slice(0, 10)));
  console.log({
    movimientos: movimientos.length, personas: filas.length, sinBaja: activos.length,
    padronActual: padron.length, padronEnTodos: filas.filter((f) => delPadron.has(String(f.fila[12]).slice(0, 10))).length,
    padronEnSinBaja: activos.filter((f) => delPadron.has(String(f.fila[12]).slice(0, 10))).length,
    repetidos: { nombre: repetidos('n'), curp: repetidos(12), rfc: repetidos(11) },
    gruposConVariasCurp: [...personas.values()].filter((l) => new Set(l.map((i) => datos[i].curp.slice(0, 10)).filter(Boolean)).size > 1).length,
  });
  console.log('en cero por columna', enCero);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
