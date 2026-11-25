import { Table, Column, Model, DataType } from 'sequelize-typescript';

@Table({ tableName: 'horarios', underscored: true, timestamps: true })
export class Horario extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @Column({ type: DataType.INTEGER, allowNull: false, field: 'empleado_id' })
  declare empleadoId: number;

  /** CURP tal como viene de nómina (se consulta por sus primeros 10 caracteres). */
  @Column({ type: DataType.STRING(18), allowNull: false })
  declare curp: string;

  @Column({ type: DataType.STRING(20), allowNull: true, field: 'h_mat' })
  declare hMat: string | null;

  @Column({ type: DataType.STRING(20), allowNull: true, field: 'h_ves' })
  declare hVes: string | null;

  @Column({ type: DataType.SMALLINT, allowNull: true })
  declare tarj: number | null;
}
