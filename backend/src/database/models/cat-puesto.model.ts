import { Table, Column, Model, DataType } from 'sequelize-typescript';

@Table({ tableName: 'cat_puestos', underscored: true, timestamps: true })
export class CatPuesto extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  /** Código del puesto (7 caracteres; los dos últimos dígitos son el nivel). Indexado, no único. */
  @Column({ type: DataType.STRING(10), allowNull: false })
  declare clave: string;

  @Column({ type: DataType.STRING(80), allowNull: false })
  declare descripcion: string;

  @Column({ type: DataType.SMALLINT, allowNull: false })
  declare nivel: number;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare activo: boolean;
}
