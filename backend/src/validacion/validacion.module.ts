import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { LoteNomina } from '../database/models/lote-nomina.model';
import { BitacoraMovimiento } from '../database/models/bitacora-movimiento.model';
import { JwtAuthModule } from '../auth/jwt-auth.module';
import { MovimientosModule } from '../movimientos/movimientos.module';
import { SafModule } from '../saf/saf.module';
import { ValidacionController } from './validacion.controller';
import { NominaController } from './nomina.controller';
import { ValidacionService } from './validacion.service';

@Module({
  imports: [SequelizeModule.forFeature([LoteNomina, BitacoraMovimiento]), JwtAuthModule, MovimientosModule, SafModule],
  controllers: [ValidacionController, NominaController],
  providers: [ValidacionService],
})
export class ValidacionModule {}
