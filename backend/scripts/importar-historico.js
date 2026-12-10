/**
 * Carga el histórico de movimientos (Excel del sistema anterior) en la tabla movimientos. La lógica vive en
 * el seeder src/database/seeders/20261210110000-movimientos-historicos.js.
 *   node scripts/importar-historico.js <archivo.xlsx>            prueba: solo reporta, no escribe
 *   node scripts/importar-historico.js <archivo.xlsx> --aplicar  carga
 */
const path = require('path');
const { importar } = require('../src/database/seeders/20261210110000-movimientos-historicos');

const [archivo] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!archivo) {
  console.error('Falta la ruta del archivo .xlsx');
  process.exit(1);
}
importar({ archivo: path.resolve(archivo), aplicar: process.argv.includes('--aplicar') }).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
