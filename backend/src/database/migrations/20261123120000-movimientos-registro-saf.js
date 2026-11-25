'use strict';

/**
 * Al enviar una alta a nomina tambien se registra a la persona en saf (s_usuario y s_users).
 * Estas columnas guardan el resultado, para no duplicar el registro y poder reintentarlo si saf falla:
 *   saf_usuario_id       id creado (o ya existente) en saf.s_usuario  (otra base: sin llave foranea)
 *   saf_sincronizado_at  cuando se registro
 *   saf_error            ultimo error, si el registro fallo
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn('movimientos', 'saf_usuario_id', { type: Sequelize.INTEGER, allowNull: true });
    await queryInterface.addColumn('movimientos', 'saf_sincronizado_at', { type: Sequelize.DATE, allowNull: true });
    await queryInterface.addColumn('movimientos', 'saf_error', { type: Sequelize.STRING(250), allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn('movimientos', 'saf_error');
    await queryInterface.removeColumn('movimientos', 'saf_sincronizado_at');
    await queryInterface.removeColumn('movimientos', 'saf_usuario_id');
  },
};
