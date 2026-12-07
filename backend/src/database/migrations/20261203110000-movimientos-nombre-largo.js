'use strict';

/** Hay personas en la plantilla con nombres más largos que los límites del sistema anterior. */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.changeColumn('movimientos', 'nombre', { type: Sequelize.STRING(100), allowNull: false });
    await queryInterface.changeColumn('movimientos', 'nombres', { type: Sequelize.STRING(60), allowNull: true });
  },
  async down(queryInterface, Sequelize) {
    await queryInterface.changeColumn('movimientos', 'nombre', { type: Sequelize.STRING(60), allowNull: false });
    await queryInterface.changeColumn('movimientos', 'nombres', { type: Sequelize.STRING(40), allowNull: true });
  },
};
