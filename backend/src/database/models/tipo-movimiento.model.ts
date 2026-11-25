import { Table, Column, Model, DataType, HasMany } from 'sequelize-typescript';
import { SubtipoMovimiento } from './subtipo-movimiento.model';

@Table({
  tableName: 'cat_tipos_movimiento',
  underscored: true,
  timestamps: true,
})
export class TipoMovimiento extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  /** Código del tipo (A, B, P, T, L). Indexado, no único. */
  @Column({ type: DataType.STRING(1), allowNull: false })
  declare clave: string;

  @Column({ type: DataType.STRING(30), allowNull: false })
  declare nombre: string;

  @HasMany(() => SubtipoMovimiento, 'tipoMovimientoId')
  declare subtipos: SubtipoMovimiento[];
}
