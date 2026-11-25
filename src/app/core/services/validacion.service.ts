import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Estatus de envío a nómina: 0 = pendiente (nómina aún no lo toma), 1 = enviado (nómina lo confirmó). */
export type EstatusValidacion = 0 | 1;

export interface FilaValidacion {
  origen: 'movimiento' | 'baja';
  anio: number;
  noQna: number;
  clave: string;
  folio: string | null;
  tipoMov: string;
  tipo: string;
  rfc: string | null;
  curp: string | null;
  nombre: string;
  puesto: string | null;
  adscripcion: string | null;
  motivo: string | null;
  fecha: string;
  documOk: string | null;
  estatus: EstatusValidacion;
  id: number | null;
  /** Altas enviadas a nómina: si ya se registró a la persona en saf (s_usuario y s_users). */
  saf: 'registrada' | 'pendiente' | 'error' | null;
  safError: string | null;
  /** Último motivo de rechazo de nómina (sigue pendiente). */
  estatusMotivo: string | null;
}

export interface ResultadoSaf {
  registradas: number;
  yaExistian: number;
  transferidas: number;
  errores: { folio: string; mensaje: string }[];
}

export interface ConcentradoValidacion {
  resumen: { pendiente: number; enviado: number };
  filas: FilaValidacion[];
}

@Injectable({ providedIn: 'root' })
export class ValidacionService {
  private readonly url = `${environment.apiUrl}/validacion`;

  constructor(private readonly http: HttpClient) {}

  listar(anio: number, noQna: number): Observable<ConcentradoValidacion> {
    return this.http.get<ConcentradoValidacion>(this.url, { params: { anio, noQna } });
  }

  /** Todo lo pendiente por enviar a nómina, de cualquier quincena. */
  pendientes(): Observable<ConcentradoValidacion> {
    return this.http.get<ConcentradoValidacion>(`${this.url}/pendientes`);
  }

  /** Altas enviadas a nómina que aún no se registran en saf. */
  pendientesSaf(): Observable<{ pendientes: number }> {
    return this.http.get<{ pendientes: number }>(`${this.url}/saf-pendientes`);
  }

  reintentarSaf(): Observable<ResultadoSaf> {
    return this.http.post<ResultadoSaf>(`${this.url}/reintentar-saf`, {});
  }
}
