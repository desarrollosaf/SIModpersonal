'use strict';

/** Datos de nacimiento de las altas (el sexo ya existía en la tabla). */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'fecha_nacimiento', { type: Sequelize.DATEONLY, allowNull: true });
    await queryInterface.addColumn('movimientos', 'entidad_nacimiento', { type: Sequelize.STRING(40), allowNull: true });
  },
  async down(queryInterface) {
    await queryInterface.removeColumn('movimientos', 'entidad_nacimiento');
    await queryInterface.removeColumn('movimientos', 'fecha_nacimiento');
  },
};
