import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Percepcion {
  cve: number;
  descripcion?: string;
  importe: number;
}

/** Datos del puesto actual de una persona, para pre-llenar una promoción. */
export interface DatosPuesto {
  puestoClave: string | null;
  puesto: string | null;
  nivel: number | null;
  rango: number | null;
  tipCon: string | null;
  tipoNomina: string | null;
  origen: string | null;
  horario: string | null;
  hMat: string | null;
  hVes: string | null;
  tarj: number | null;
  ctaBan: string | null;
  /** Percepciones registradas de la persona (nómina o su último movimiento). */
  percepciones: { cve: number; importe: number }[];
}

export interface Movimiento {
  /** Las bajas del concentrado no tienen folio (vacío) y vienen con esBaja. */
  folio: string;
  esBaja?: boolean;
  estatusBaja?: 0 | 1;
  /** Envío a nómina: 0 = pendiente, 1 = enviado. */
  estatus?: 0 | 1;
  estatusMotivo?: string | null;
  id?: number;
  fecMov: string;
  noQna: number;
  tipoMov: string;
  subtipoMov: string;
  tipMov: string;
  tipoMovNombre: string;
  subtipoMovNombre: string;
  curp: string;
  rfc: string | null;
  homoclave: string | null;
  nombre: string;
  nombres: string | null;
  primerApellido: string | null;
  segundoApellido: string | null;
  sexo: string | null;
  dependenciaId: number | null;
  /** Adscripción anterior (solo transferencia). */
  dependenciaAntId?: number | null;
  direccionAntId?: number | null;
  departamentoAntId?: number | null;
  dependenciaAnt?: string | null;
  direccionAnt?: string | null;
  departamentoAnt?: string | null;
  direccionId: number | null;
  departamentoId: number | null;
  adscripcion: string | null;
  puestoClave: string;
  puesto: string | null;
  nivel: number | null;
  rango: number;
  percepA: string | null;
  tipCon: string | null;
  tipoNomina: string;
  fAlta: string | null;
  fTerm: string | null;
  reemp: string | null;
  sustituyePlaza?: boolean;
  sustituidoRfc?: string | null;
  sustituidoNombre?: string | null;
  sustituidoPuesto?: string | null;
  horario: string | null;
  hMat: string | null;
  hVes: string | null;
  tarj: number | null;
  ctaBan: string | null;
  obs: string | null;
  documOk: string;
  transmitido: boolean;
  percepciones?: Percepcion[];
  totalPercepciones?: number;
  percepcionesAnteriores?: number | null;
}

export interface GuardarMovimiento {
  folio?: string;
  fecMov: string;
  noQna: number;
  tipoMov: string;
  subtipoMov: string;
  curp: string;
  rfc?: string;
  homoclave?: string;
  nombres: string;
  primerApellido: string;
  segundoApellido?: string;
  sexo?: string;
  dependenciaId: number;
  direccionId?: number;
  departamentoId?: number;
  puestoClave: string;
  rango: number;
  tipCon?: string;
  tipoNomina: string;
  fAlta?: string;
  fTerm?: string;
  reemp?: string;
  sustituyePlaza?: boolean;
  sustituidoRfc?: string;
  horario?: string;
  hMat?: string;
  hVes?: string;
  tarj?: number;
  ctaBan?: string;
  obs?: string;
  documOk?: string;
  percepciones: { cve: number; importe: number }[];
}

export interface FiltroMovimientos {
  anio?: string;
  qnaInicial?: number | null;
  qnaFinal?: number | null;
  tipoMov?: string;
  nomina?: string;
  q?: string;
  page?: number;
  limit?: number;
}

export interface PaginaMovimientos {
  total: number;
  page: number;
  limit: number;
  datos: Movimiento[];
}

function aParams(filtro: FiltroMovimientos): HttpParams {
  let params = new HttpParams();
  for (const [clave, valor] of Object.entries(filtro)) {
    if (valor !== undefined && valor !== null && valor !== '') params = params.set(clave, String(valor));
  }
  return params;
}

export interface ResultadoRenapo {
  estado: 'encontrada' | 'no_encontrada' | 'no_disponible';
  mensaje: string;
  datos?: { curp: string; nombres: string; primerApellido: string; segundoApellido: string; sexo: string; fechaNacimiento: string; entidad: string; statusCurp: string; statusCurpDesc: string };
}

export interface ResultadoRfc {
  estado: 'valido' | 'invalido' | 'no_disponible';
  mensaje: string;
  nombre?: string;
  coincideCurp?: boolean | null;
}

export interface Persona {
  id: number;
  activo: boolean;
  nombres: string;
  primerApellido: string;
  segundoApellido: string;
  nombre: string;
  curp: string;
  rfc: string;
  puesto: string;
  dependencia: string;
  direccion: string;
  departamento: string;
}

@Injectable({ providedIn: 'root' })
export class MovimientosService {
  private readonly url = `${environment.apiUrl}/movimientos`;

  constructor(private readonly http: HttpClient) {}

  listar(filtro: FiltroMovimientos): Observable<PaginaMovimientos> {
    return this.http.get<PaginaMovimientos>(this.url, { params: aParams(filtro) });
  }

  obtener(folio: string): Observable<Movimiento> {
    return this.http.get<Movimiento>(`${this.url}/${folio}`);
  }

  /** Puesto, nivel, rango, contratación y nómina actuales de la persona (promoción). */
  datosPuesto(curp: string): Observable<DatosPuesto> {
    return this.http.get<DatosPuesto>(`${this.url}/datos-puesto`, { params: { curp } });
  }

  /** Problemas con el RFC y la CURP de una alta: que no coincidan o que ya existan en saf. */
  verificarIdentidad(rfc: string, curp: string, subtipo: string, folio?: string): Observable<{ problemas: string[] }> {
    return this.http.get<{ problemas: string[] }>(`${this.url}/verificar-identidad`, {
      params: { rfc, curp, subtipo, ...(folio ? { folio } : {}) },
    });
  }

  /** Consulta la CURP ante RENAPO (Verificamex). Cada consulta nueva consume tokens. */
  verificarRenapo(curp: string): Observable<ResultadoRenapo> {
    return this.http.post<ResultadoRenapo>(this.url.replace(/movimientos$/, 'curp/verificar'), { curp });
  }

  /** Valida el RFC completo ante el SAT (Verificamex). Cada consulta nueva consume tokens. */
  verificarRfcSat(rfc: string, curp: string): Observable<ResultadoRfc> {
    return this.http.post<ResultadoRfc>(this.url.replace(/movimientos$/, 'curp/rfc'), { rfc, curp });
  }

  /** Personas de saf (s_usuario), activas o no. */
  personas(q: string, page: number, limit: number): Observable<{ total: number; datos: Persona[] }> {
    return this.http.get<{ total: number; datos: Persona[] }>(`${this.url}/personas`, { params: aParams({ q: q || undefined, page, limit }) });
  }

  persona(id: number): Observable<{ persona: Persona; movimientos: Movimiento[] }> {
    return this.http.get<{ persona: Persona; movimientos: Movimiento[] }>(`${this.url}/personas/${id}`);
  }

  siguienteFolio(anio?: string): Observable<{ folio: string }> {
    return this.http.get<{ folio: string }>(`${this.url}/siguiente-folio`, { params: aParams({ anio }) });
  }

  crear(datos: GuardarMovimiento): Observable<Movimiento> {
    return this.http.post<Movimiento>(this.url, datos);
  }

  actualizar(folio: string, datos: GuardarMovimiento): Observable<Movimiento> {
    return this.http.put<Movimiento>(`${this.url}/${folio}`, datos);
  }

  transmitir(folio: string): Observable<Movimiento> {
    return this.http.post<Movimiento>(`${this.url}/${folio}/transmitir`, {});
  }

  eliminar(folio: string): Observable<{ folio: string; eliminado: boolean }> {
    return this.http.delete<{ folio: string; eliminado: boolean }>(`${this.url}/${folio}`);
  }

  exportar(filtro: FiltroMovimientos): Observable<Blob> {
    return this.http.get(`${this.url}/exportar`, { params: aParams(filtro), responseType: 'blob' });
  }
}
