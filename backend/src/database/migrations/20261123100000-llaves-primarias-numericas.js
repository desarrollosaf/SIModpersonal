'use strict';

/**
 * Llaves por indice numerico, no por valor de caracter.
 *
 * Antes, varias tablas usaban un texto como llave primaria (folio, clave del puesto, CURP...) y otras
 * tablas lo referenciaban por ese texto. Ahora cada tabla tiene un `id` numerico autoincremental como
 * PK y las llaves foraneas apuntan a ese id:
 *
 *   cat_tipos_movimiento      PK id        (clave UNICA)
 *   cat_subtipos_movimiento   PK id        FK tipo_movimiento_id -> cat_tipos_movimiento.id  (tipo+clave UNICA)
 *   cat_puestos               PK id        (clave UNICA)
 *   movimientos               PK id        (folio UNICO)   FK puesto_id, subtipo_movimiento_id
 *   movimiento_percepciones   FK movimiento_id -> movimientos.id  (reemplaza a folio)
 *   empleados                 PK id        (curp UNICA)    FK puesto_id
 *   horarios                  PK id        FK empleado_id -> empleados.id
 *   pagos_descuentos          FK empleado_id -> empleados.id
 * Y las tablas de bitacora/historico ahora tienen llaves foraneas reales (movimiento_id, lote_id y la baja
 * de origen) con ON DELETE SET NULL, para que el registro de auditoria no se pierda al borrar el original.
 *
 * Los codigos (folio, curp, clave) siguen existiendo y son los que ve el usuario y usa la API.
 * tipo_mov / subtipo_mov se conservan en movimientos como codigos de consulta (no son llaves).
 * Antes de correrla se respaldo la base; la reversa se hace con ese respaldo.
 */
const FKS_A_QUITAR = [
  ['movimiento_percepciones', 'movimientos'],
  ['movimientos', 'cat_puestos'],
  ['movimientos', 'cat_subtipos_movimiento'],
  ['empleados', 'cat_puestos'],
  ['cat_subtipos_movimiento', 'cat_tipos_movimiento'],
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const q = (sql) => queryInterface.sequelize.query(sql);

    // 1) Quitar las llaves foraneas por texto (se recrean por id mas abajo)
    for (const [tabla, referenciada] of FKS_A_QUITAR) {
      const [fks] = await q(
        `SELECT constraint_name AS nombre FROM information_schema.referential_constraints
         WHERE constraint_schema = DATABASE() AND table_name = '${tabla}' AND referenced_table_name = '${referenciada}'`,
      );
      for (const { nombre } of fks) await q(`ALTER TABLE ${tabla} DROP FOREIGN KEY \`${nombre}\``);
    }

    // 2) Tipos y subtipos de movimiento
    await q(`ALTER TABLE cat_tipos_movimiento DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD UNIQUE KEY uq_cat_tipos_movimiento_clave (clave)`);
    await q(`ALTER TABLE cat_subtipos_movimiento DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD COLUMN tipo_movimiento_id INT NULL AFTER id`);
    await q(`UPDATE cat_subtipos_movimiento s JOIN cat_tipos_movimiento t ON t.clave = s.tipo SET s.tipo_movimiento_id = t.id`);
    await q(`ALTER TABLE cat_subtipos_movimiento MODIFY tipo_movimiento_id INT NOT NULL,
             ADD UNIQUE KEY uq_cat_subtipos_tipo_clave (tipo_movimiento_id, clave),
             ADD CONSTRAINT fk_subtipos_tipo_movimiento FOREIGN KEY (tipo_movimiento_id)
               REFERENCES cat_tipos_movimiento (id) ON UPDATE CASCADE ON DELETE RESTRICT`);

    // 3) Puestos
    await q(`ALTER TABLE cat_puestos DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD UNIQUE KEY uq_cat_puestos_clave (clave)`);

    // 4) Movimientos
    await q(`ALTER TABLE movimientos DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD UNIQUE KEY uq_movimientos_folio (folio),
             ADD COLUMN puesto_id INT NULL, ADD COLUMN subtipo_movimiento_id INT NULL`);
    await q(`UPDATE movimientos m JOIN cat_puestos p ON p.clave = m.puesto_clave SET m.puesto_id = p.id`);
    await q(`UPDATE movimientos m
             JOIN cat_tipos_movimiento t ON t.clave = m.tipo_mov
             JOIN cat_subtipos_movimiento s ON s.tipo_movimiento_id = t.id AND s.clave = m.subtipo_mov
             SET m.subtipo_movimiento_id = s.id`);
    await q(`ALTER TABLE movimientos MODIFY subtipo_movimiento_id INT NOT NULL,
             ADD CONSTRAINT fk_movimientos_puesto FOREIGN KEY (puesto_id) REFERENCES cat_puestos (id)
               ON UPDATE CASCADE ON DELETE RESTRICT,
             ADD CONSTRAINT fk_movimientos_subtipo FOREIGN KEY (subtipo_movimiento_id)
               REFERENCES cat_subtipos_movimiento (id) ON UPDATE CASCADE ON DELETE RESTRICT`);
    await q(`ALTER TABLE movimientos DROP COLUMN puesto_clave`);

    // 5) Percepciones del movimiento: por id del movimiento, no por folio
    await q(`ALTER TABLE movimiento_percepciones ADD COLUMN movimiento_id INT NULL AFTER id`);
    await q(`UPDATE movimiento_percepciones p JOIN movimientos m ON m.folio = p.folio SET p.movimiento_id = m.id`);
    await q(`ALTER TABLE movimiento_percepciones MODIFY movimiento_id INT NOT NULL,
             DROP INDEX uq_movimiento_percepciones_folio_orden,
             ADD UNIQUE KEY uq_movimiento_percepciones_movimiento_orden (movimiento_id, orden),
             ADD CONSTRAINT fk_percepciones_movimiento FOREIGN KEY (movimiento_id) REFERENCES movimientos (id)
               ON UPDATE CASCADE ON DELETE CASCADE`);
    await q(`ALTER TABLE movimiento_percepciones DROP COLUMN folio`);

    // 6) Bitacoras e historico: llaves foraneas reales (SET NULL: la auditoria sobrevive al registro original)
    await q(`ALTER TABLE movimientos_bitacora ADD COLUMN movimiento_id INT NULL AFTER id`);
    await q(`UPDATE movimientos_bitacora b JOIN movimientos m ON m.folio = b.folio SET b.movimiento_id = m.id`);
    await q(`ALTER TABLE movimientos_bitacora ADD CONSTRAINT fk_mov_bitacora_movimiento FOREIGN KEY (movimiento_id)
             REFERENCES movimientos (id) ON UPDATE CASCADE ON DELETE SET NULL`);

    await q(`ALTER TABLE bitacora_movimientos ADD COLUMN movimiento_id INT NULL AFTER id`);
    await q(`UPDATE bitacora_movimientos b JOIN movimientos m ON m.folio = b.folio SET b.movimiento_id = m.id`);
    await q(`UPDATE bitacora_movimientos SET lote_id = NULL WHERE lote_id IS NOT NULL AND lote_id NOT IN (SELECT id FROM lotes_nomina)`);
    await q(`UPDATE bitacora_movimientos SET entidad_id = NULL WHERE entidad_id IS NOT NULL AND entidad_id NOT IN (SELECT id FROM bajas_temporal)`);
    await q(`ALTER TABLE bitacora_movimientos
             ADD CONSTRAINT fk_bitacora_mov_movimiento FOREIGN KEY (movimiento_id) REFERENCES movimientos (id)
               ON UPDATE CASCADE ON DELETE SET NULL,
             ADD CONSTRAINT fk_bitacora_mov_lote FOREIGN KEY (lote_id) REFERENCES lotes_nomina (id)
               ON UPDATE CASCADE ON DELETE SET NULL,
             ADD CONSTRAINT fk_bitacora_mov_baja FOREIGN KEY (entidad_id) REFERENCES bajas_temporal (id)
               ON UPDATE CASCADE ON DELETE SET NULL`);

    await q(`ALTER TABLE movimientos_historico ADD COLUMN movimiento_id INT NULL AFTER id`);
    await q(`UPDATE movimientos_historico h JOIN movimientos m ON m.folio = h.folio SET h.movimiento_id = m.id`);
    await q(`UPDATE movimientos_historico SET origen_id = NULL WHERE origen_id IS NOT NULL AND origen_id NOT IN (SELECT id FROM bajas_temporal)`);
    await q(`ALTER TABLE movimientos_historico
             ADD CONSTRAINT fk_historico_movimiento FOREIGN KEY (movimiento_id) REFERENCES movimientos (id)
               ON UPDATE CASCADE ON DELETE SET NULL,
             ADD CONSTRAINT fk_historico_baja FOREIGN KEY (origen_id) REFERENCES bajas_temporal (id)
               ON UPDATE CASCADE ON DELETE SET NULL`);

    // 7) Nomina (empleados, horarios, pagos): id numerico; la CURP sigue siendo unica
    await q(`ALTER TABLE empleados DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD UNIQUE KEY uq_empleados_curp (curp), ADD COLUMN puesto_id INT NULL`);
    await q(`UPDATE empleados e JOIN cat_puestos p ON p.clave = e.puesto_clave SET e.puesto_id = p.id`);
    await q(`ALTER TABLE empleados ADD CONSTRAINT fk_empleados_puesto FOREIGN KEY (puesto_id) REFERENCES cat_puestos (id)
             ON UPDATE CASCADE ON DELETE SET NULL`);
    await q(`ALTER TABLE empleados DROP COLUMN puesto_clave`);

    await q(`ALTER TABLE horarios DROP PRIMARY KEY, ADD COLUMN id INT NOT NULL AUTO_INCREMENT FIRST,
             ADD PRIMARY KEY (id), ADD COLUMN empleado_id INT NULL`);
    await q(`UPDATE horarios h JOIN empleados e ON e.curp = h.curp SET h.empleado_id = e.id`);
    await q(`ALTER TABLE pagos_descuentos ADD COLUMN empleado_id INT NULL AFTER id`);
    await q(`UPDATE pagos_descuentos p JOIN empleados e ON SUBSTRING(e.curp, 1, 10) = SUBSTRING(p.curp, 1, 10) SET p.empleado_id = e.id`);
    for (const tabla of ['horarios', 'pagos_descuentos']) {
      const [[{ sinEmpleado }]] = await q(`SELECT COUNT(*) AS sinEmpleado FROM ${tabla} WHERE empleado_id IS NULL`);
      // Obligatoria cuando se puede (hoy las tablas estan vacias); si hubiera huerfanos se deja opcional.
      if (Number(sinEmpleado) === 0) await q(`ALTER TABLE ${tabla} MODIFY empleado_id INT NOT NULL`);
    }
    await q(`ALTER TABLE horarios ADD UNIQUE KEY uq_horarios_empleado (empleado_id),
             ADD INDEX ix_horarios_curp10 (curp(10)),
             ADD CONSTRAINT fk_horarios_empleado FOREIGN KEY (empleado_id) REFERENCES empleados (id)
               ON UPDATE CASCADE ON DELETE CASCADE`);
    await q(`ALTER TABLE pagos_descuentos ADD INDEX ix_pagos_descuentos_empleado (empleado_id),
             ADD CONSTRAINT fk_pagos_empleado FOREIGN KEY (empleado_id) REFERENCES empleados (id)
               ON UPDATE CASCADE ON DELETE CASCADE`);
  },

  async down() {
    throw new Error(
      'Migracion irreversible: cambia llaves primarias. Para volver atras restaura el respaldo hecho antes de aplicarla.',
    );
  },
};
