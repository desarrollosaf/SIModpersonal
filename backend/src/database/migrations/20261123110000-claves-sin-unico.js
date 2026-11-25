'use strict';

/**
 * Los unicos entre los codigos de texto son solo `movimientos.folio` y `empleados.curp`.
 * La clave del puesto, la del tipo de movimiento y la del subtipo dejan de ser UNICAS: siguen indexadas
 * (para buscar rapido), pero la relacion entre tablas es por id numerico.
 * Primero se crea el indice normal y despues se quita el unico, porque la llave foranea
 * cat_subtipos_movimiento.tipo_movimiento_id necesita un indice que la respalde.
 */
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`ALTER TABLE cat_subtipos_movimiento
             ADD INDEX ix_cat_subtipos_tipo_clave (tipo_movimiento_id, clave), DROP INDEX uq_cat_subtipos_tipo_clave`);
    await q(`ALTER TABLE cat_tipos_movimiento
             ADD INDEX ix_cat_tipos_movimiento_clave (clave), DROP INDEX uq_cat_tipos_movimiento_clave`);
    await q(`ALTER TABLE cat_puestos
             ADD INDEX ix_cat_puestos_clave (clave), DROP INDEX uq_cat_puestos_clave`);
  },

  async down(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);
    await q(`ALTER TABLE cat_puestos ADD UNIQUE KEY uq_cat_puestos_clave (clave), DROP INDEX ix_cat_puestos_clave`);
    await q(`ALTER TABLE cat_tipos_movimiento ADD UNIQUE KEY uq_cat_tipos_movimiento_clave (clave), DROP INDEX ix_cat_tipos_movimiento_clave`);
    await q(`ALTER TABLE cat_subtipos_movimiento
             ADD UNIQUE KEY uq_cat_subtipos_tipo_clave (tipo_movimiento_id, clave), DROP INDEX ix_cat_subtipos_tipo_clave`);
  },
};
