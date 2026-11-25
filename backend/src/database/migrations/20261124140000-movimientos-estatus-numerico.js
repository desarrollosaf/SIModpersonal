'use strict';

/**
 * Estatus de envio a nomina como numero: 0 = pendiente, 1 = enviado.
 * (El rechazo de nomina ya no es un estatus: el movimiento sigue en 0 y el motivo queda en estatus_motivo.)
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const q = queryInterface.sequelize;
    await q.query(`UPDATE movimientos SET estatus = CASE estatus WHEN 'enviado' THEN '1' ELSE '0' END`);
    await q.query(`ALTER TABLE movimientos MODIFY COLUMN estatus TINYINT UNSIGNED NOT NULL DEFAULT 0`);
  },

  async down(queryInterface) {
    const q = queryInterface.sequelize;
    await q.query(`ALTER TABLE movimientos MODIFY COLUMN estatus VARCHAR(10) NOT NULL DEFAULT 'pendiente'`);
    await q.query(`UPDATE movimientos SET estatus = CASE estatus WHEN '1' THEN 'enviado' ELSE 'pendiente' END`);
  },
};
