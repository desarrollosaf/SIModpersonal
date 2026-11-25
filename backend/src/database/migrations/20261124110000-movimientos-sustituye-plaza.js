'use strict';

/**
 * Altas: indica si la persona sustituye una plaza y de quien (saf.s_usuario). Por ahora solo se guardan
 * el nombre y el puesto de la persona sustituida; la informacion adicional que pida el proceso se agregara despues.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'sustituye_plaza', { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: false });
    await queryInterface.addColumn('movimientos', 'sustituido_rfc', { type: Sequelize.STRING(20), allowNull: true });
    await queryInterface.addColumn('movimientos', 'sustituido_nombre', { type: Sequelize.STRING(120), allowNull: true });
    await queryInterface.addColumn('movimientos', 'sustituido_puesto', { type: Sequelize.STRING(150), allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('movimientos', 'sustituido_puesto');
    await queryInterface.removeColumn('movimientos', 'sustituido_nombre');
    await queryInterface.removeColumn('movimientos', 'sustituido_rfc');
    await queryInterface.removeColumn('movimientos', 'sustituye_plaza');
  },
};
