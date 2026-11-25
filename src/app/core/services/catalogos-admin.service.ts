import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type TipoCampo = 'texto' | 'numero' | 'decimal' | 'bool' | 'select';

export interface CampoCatalogo {
  nombre: string;
  etiqueta: string;
  tipo: TipoCampo;
  requerido: boolean;
  max?: number;
  opciones?: { valor: string | number; etiqueta: string }[];
  soloAlta: boolean;
  ocultarEnTabla: boolean;
  ayuda?: string;
}

export interface MetaCatalogo {
  clave: string;
  titulo: string;
  descripcion: string;
  pk: string[];
  campos: CampoCatalogo[];
  filtros: string[];
  borradoLogico: boolean;
  campoActivo: string;
  conBitacora: boolean;
}

export type FilaCatalogo = Record<string, string | number | null> & { _id: string };

export interface PaginaCatalogo {
  total: number;
  page: number;
  limit: number;
  filas: FilaCatalogo[];
}

export interface CambioHistorial {
  id: number;
  accion: string;
  campo: string | null;
  rango?: number | null;
  valor_anterior: string | number | null;
  valor_nuevo: string | number | null;
  usuario_rfc: string | null;
  created_at: string;
}

@Injectable({ providedIn: 'root' })
export class CatalogosAdminService {
  private readonly base = `${environment.apiUrl}/admin/catalogos`;

  constructor(private readonly http: HttpClient) {}

  lista(): Observable<{ clave: string; titulo: string; descripcion: string }[]> {
    return this.http.get<{ clave: string; titulo: string; descripcion: string }[]>(this.base);
  }

  meta(catalogo: string): Observable<MetaCatalogo> {
    return this.http.get<MetaCatalogo>(`${this.base}/${catalogo}/meta`);
  }

  listar(catalogo: string, p: { search: string; page: number; limit: number; filtros: Record<string, string> }): Observable<PaginaCatalogo> {
    let params = new HttpParams().set('page', p.page).set('limit', p.limit);
    if (p.search) params = params.set('search', p.search);
    for (const [k, v] of Object.entries(p.filtros)) if (v !== '') params = params.set(`f_${k}`, v);
    return this.http.get<PaginaCatalogo>(`${this.base}/${catalogo}`, { params });
  }

  crear(catalogo: string, datos: Record<string, unknown>): Observable<unknown> {
    return this.http.post(`${this.base}/${catalogo}`, datos);
  }

  actualizar(catalogo: string, id: string, datos: Record<string, unknown>): Observable<unknown> {
    return this.http.put(`${this.base}/${catalogo}/${id}`, datos);
  }

  eliminar(catalogo: string, id: string): Observable<unknown> {
    return this.http.delete(`${this.base}/${catalogo}/${id}`);
  }

  historial(catalogo: string, id: string): Observable<CambioHistorial[]> {
    return this.http.get<CambioHistorial[]>(`${this.base}/${catalogo}/${id}/historial`);
  }
}
