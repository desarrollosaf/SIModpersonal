import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
} from 'sequelize-typescript';
import { TipoMovimiento } from './tipo-movimiento.model';

@Table({
  tableName: 'cat_subtipos_movimiento',
  underscored: true,
  timestamps: true,
})
export class SubtipoMovimiento extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @ForeignKey(() => TipoMovimiento)
  @Column({ type: DataType.INTEGER, allowNull: false, field: 'tipo_movimiento_id' })
  declare tipoMovimientoId: number;

  /** Código del tipo (copia de cat_tipos_movimiento.clave, para consultar sin unir). */
  @Column({ type: DataType.STRING(1), allowNull: false })
  declare tipo: string;

  /** Código del subtipo (NUE, REN...). Indexado junto con su tipo, no único. */
  @Column({ type: DataType.STRING(3), allowNull: false })
  declare clave: string;

  @Column({ type: DataType.STRING(40), allowNull: false })
  declare nombre: string;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare activo: boolean;
}
