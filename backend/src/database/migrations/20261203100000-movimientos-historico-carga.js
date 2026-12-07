'use strict';

/** Prepara movimientos para convivir con el histórico cargado del sistema anterior. */
module.exports = {
  async up(queryInterface, Sequelize) {
    // SISTEMA = capturado aquí; HISTORICO = cargado del sistema anterior (no se envía a nómina ni a saf).
    await queryInterface.addColumn('movimientos', 'origen', { type: Sequelize.STRING(10), allowNull: false, defaultValue: 'SISTEMA' });
    // El año sale de la fecha: en el histórico no siempre coincide con la terminación del folio.
    await queryInterface.sequelize.query('ALTER TABLE movimientos ADD COLUMN anio SMALLINT GENERATED ALWAYS AS (YEAR(fec_mov)) STORED');
    await queryInterface.addIndex('movimientos', ['anio', 'no_qna'], { name: 'ix_movimientos_anio_qna' });
    await queryInterface.addColumn('movimientos', 'puesto_clave_origen', { type: Sequelize.STRING(10), allowNull: true });
    await queryInterface.sequelize.query('ALTER TABLE movimientos MODIFY subtipo_movimiento_id INT NULL');

    // Subtipos que solo existen en el histórico: inactivos, se muestran pero no se pueden capturar.
    for (const clave of ['ACON', 'ACDE', 'AREC', 'AREN', 'BREC', 'BREI', 'PCON', 'PREI']) {
      await queryInterface.sequelize.query(
        `INSERT INTO cat_subtipos_movimiento (tipo_movimiento_id, tipo, clave, nombre, activo, created_at, updated_at)
         SELECT t.id, t.clave, :sub, :nombre, 0, NOW(), NOW() FROM cat_tipos_movimiento t
         WHERE t.clave = :tipo AND NOT EXISTS (SELECT 1 FROM cat_subtipos_movimiento s WHERE s.tipo = :tipo AND s.clave = :sub)`,
        { replacements: { tipo: clave[0], sub: clave.slice(1), nombre: `${clave.slice(1)} (HISTORICO)` } },
      );
    }
  },
  async down(queryInterface) {
    await queryInterface.sequelize.query("DELETE FROM movimientos WHERE origen = 'HISTORICO'");
    await queryInterface.sequelize.query("DELETE FROM cat_subtipos_movimiento WHERE nombre LIKE '% (HISTORICO)'");
    await queryInterface.sequelize.query('ALTER TABLE movimientos MODIFY subtipo_movimiento_id INT NOT NULL');
    await queryInterface.removeColumn('movimientos', 'puesto_clave_origen');
    await queryInterface.removeIndex('movimientos', 'ix_movimientos_anio_qna');
    await queryInterface.removeColumn('movimientos', 'anio');
    await queryInterface.removeColumn('movimientos', 'origen');
  },
};
