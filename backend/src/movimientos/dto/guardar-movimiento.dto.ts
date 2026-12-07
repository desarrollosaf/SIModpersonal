import { Type } from 'class-transformer';
import {
  ValidateIf,
  IsBoolean,
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class PercepcionDto {
  @IsInt()
  @Min(1)
  cve: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  importe: number;
}

export class GuardarMovimientoDto {
  /** Solo al crear: "NNNNAA". Si no se manda se asigna el siguiente consecutivo del año. */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'folio debe tener 6 dígitos (NNNNAA)' })
  folio?: string;

  @IsISO8601({ strict: true })
  fecMov: string;

  @IsInt()
  @Min(1)
  @Max(24)
  noQna: number;

  @IsIn(['A', 'B', 'P', 'T', 'L'])
  tipoMov: string;

  @IsString()
  @Length(3, 3)
  subtipoMov: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(18)
  curp: string;

  @IsOptional()
  @IsString()
  @MaxLength(14)
  rfc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(3)
  homoclave?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  nombres: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  primerApellido: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  segundoApellido?: string;

  @IsOptional()
  @IsIn(['M', 'F', 'H'])
  sexo?: string;

  @IsOptional()
  @IsInt()
  adsAnt?: number;

  /** Obligatoria salvo en licencia y baja (que no capturan adscripción, puesto ni rango). */
  @ValidateIf((o: GuardarMovimientoDto) => o.tipoMov !== 'L' && o.tipoMov !== 'B')
  @IsInt()
  @Min(1)
  dependenciaId: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  direccionId?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  departamentoId?: number;

  /** La licencia, la baja y la transferencia no capturan puesto ni rango. */
  @ValidateIf((o: GuardarMovimientoDto) => o.tipoMov !== 'L' && o.tipoMov !== 'T' && o.tipoMov !== 'B')
  @IsString()
  @IsNotEmpty()
  @MaxLength(10)
  puestoClave: string;

  @ValidateIf((o: GuardarMovimientoDto) => o.tipoMov !== 'L' && o.tipoMov !== 'T' && o.tipoMov !== 'B')
  @IsInt()
  @Min(1)
  rango: number;

  @IsOptional()
  @IsIn(['C', 'B', 'S', 'T', 'O'])
  tipCon?: string;

  @IsIn(['D', 'P', 'H'])
  tipoNomina: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  fAlta?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  fTerm?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  reemp?: string;

  /** Alta que sustituye una plaza: RFC (N_Usuario) de la persona sustituida; el nombre y el puesto se toman de saf. */
  @IsOptional()
  @IsBoolean()
  sustituyePlaza?: boolean;

  @ValidateIf((o: GuardarMovimientoDto) => o.sustituyePlaza === true)
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  sustituidoRfc?: string;

  @IsOptional()
  @IsIn(['O', 'E', 'V'])
  horario?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  hMat?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  hVes?: string;

  @IsOptional()
  @IsIn([0, 1])
  tarj?: number;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  ctaBan?: string;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  obs?: string;

  /** S documentación completa, N incompleta. T solo lo asigna el endpoint de transmisión. */
  @IsOptional()
  @IsIn(['S', 'N'])
  documOk?: string;

  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => PercepcionDto)
  percepciones: PercepcionDto[];
}
