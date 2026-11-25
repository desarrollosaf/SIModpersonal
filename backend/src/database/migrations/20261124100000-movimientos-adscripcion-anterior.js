'use strict';

/**
 * Transferencia: cambia a la persona de adscripcion. Ademas de la nueva (dependencia_id, direccion_id,
 * departamento_id) se conserva la que tenia (ids de saf.t_dependencia / t_direccion / t_departamento).
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'dependencia_ant_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('movimientos', 'direccion_ant_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('movimientos', 'departamento_ant_id', { type: Sequelize.INTEGER, allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('movimientos', 'departamento_ant_id');
    await queryInterface.removeColumn('movimientos', 'direccion_ant_id');
    await queryInterface.removeColumn('movimientos', 'dependencia_ant_id');
  },
};
