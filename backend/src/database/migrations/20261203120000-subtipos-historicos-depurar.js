'use strict';

/**
 * ACON es ALTA, CONTRATO. ACDE, AREC, AREN, BREC, BREI, PCON y PREI nunca existieron (mal capturados): salen
 * del catálogo; sus movimientos conservan el código original, sin liga al catálogo.
 */
const MAL_CAPTURADOS = ['ACDE', 'AREC', 'AREN', 'BREC', 'BREI', 'PCON', 'PREI'];

module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql, { replacements: { claves: MAL_CAPTURADOS } });
    await q("UPDATE cat_subtipos_movimiento SET nombre = 'CONTRATO', updated_at = NOW() WHERE tipo = 'A' AND clave = 'CON'");
    await q('UPDATE movimientos SET subtipo_movimiento_id = NULL WHERE CONCAT(tipo_mov, subtipo_mov) IN (:claves)');
    await q('DELETE FROM cat_subtipos_movimiento WHERE CONCAT(tipo, clave) IN (:claves)');
  },
  async down() {
    // No se restauran claves que nunca existieron.
  },
};
