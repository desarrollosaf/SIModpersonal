'use strict';

/**
 * Estatus de envio a nomina de cada movimiento (ya no hay boton de envio):
 *   pendiente -> el sistema de nomina todavia no lo toma
 *   enviado   -> nomina lo tomo y lo confirmo (enviado_at)
 *   error     -> nomina lo rechazo (estatus_motivo)
 * Antes el envio se marcaba con docum_ok = 'T'; esa columna vuelve a ser solo informativa (S/N).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'estatus', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'pendiente' });
    await queryInterface.addColumn('movimientos', 'enviado_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('movimientos', 'estatus_motivo', { type: Sequelize.STRING(250), allowNull: true });
    await queryInterface.addIndex('movimientos', ['estatus'], { name: 'movimientos_estatus' });
    await queryInterface.sequelize.query(
      `UPDATE movimientos SET estatus = 'enviado', enviado_at = COALESCE(transmitido_at, updated_at), docum_ok = 'S' WHERE docum_ok = 'T'`,
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`UPDATE movimientos SET docum_ok = 'T' WHERE estatus = 'enviado'`);
    await queryInterface.removeIndex('movimientos', 'movimientos_estatus');
    await queryInterface.removeColumn('movimientos', 'estatus_motivo');
    await queryInterface.removeColumn('movimientos', 'enviado_at');
    await queryInterface.removeColumn('movimientos', 'estatus');
  },
};
