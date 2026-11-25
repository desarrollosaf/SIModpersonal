'use strict';

/**
 * Nombre del puesto segun la plantilla (saf.s_usuario.Puesto) al momento del movimiento. Se usa en las bajas,
 * licencias y transferencias, que no capturan puesto, para que el historial de la persona conserve su puesto.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'puesto_nombre', { type: Sequelize.STRING(150), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('movimientos', 'puesto_nombre');
  },
};
