'use strict';

/**
 * ACON (Alta, CONTRATO) solo existe en el histórico: inactivo, se muestra pero no se puede capturar.
 * En una base nueva las migraciones corren antes de que existan los tipos de movimiento, así que se
 * crea aquí. Es repetible y no hace nada si ya existe. Debe ejecutarse antes de importar el histórico.
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `INSERT INTO cat_subtipos_movimiento (tipo_movimiento_id, tipo, clave, nombre, activo, created_at, updated_at)
       SELECT t.id, 'A', 'CON', 'CONTRATO', 0, NOW(), NOW() FROM cat_tipos_movimiento t
       WHERE t.clave = 'A' AND NOT EXISTS (SELECT 1 FROM cat_subtipos_movimiento s WHERE s.tipo = 'A' AND s.clave = 'CON')`,
    );
  },

  async down() {
    // No se quita: los movimientos históricos pueden estar ligados a él.
  },
};
