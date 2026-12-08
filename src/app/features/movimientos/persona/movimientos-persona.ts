import { Component, computed, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { Movimiento, MovimientosService, Persona } from '../../../core/services/movimientos.service';

import { DetalleMovimiento } from '../../../shared/detalle-movimiento/detalle-movimiento';

import { Regresar } from '../../../shared/regresar/regresar';

const TIPOS = [
  { clave: 'A', nombre: 'Altas' },
  { clave: 'B', nombre: 'Bajas' },
  { clave: 'P', nombre: 'Promociones' },
  { clave: 'T', nombre: 'Transferencias' },
  { clave: 'L', nombre: 'Licencias' },
];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Datos de una persona de saf y su historial de movimientos, agrupado por año. */
@Component({
  selector: 'app-movimientos-persona',
  standalone: true,
  imports: [RouterLink, DetalleMovimiento, Regresar],
  templateUrl: './movimientos-persona.html',
  styleUrl: './movimientos-persona.scss',
})
export class MovimientosPersona {
  protected readonly persona = signal<Persona | null>(null);
  protected readonly movimientos = signal<Movimiento[]>([]);
  protected readonly error = signal('');
  /** Folio que se está consultando en el modal ('' = cerrado). */
  protected readonly detalle = signal('');
  /** '' = todos los tipos. */
  protected readonly filtro = signal('');

  protected readonly iniciales = computed(() =>
    (this.persona()?.nombre ?? '').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join(''),
  );

  /** Solo los tipos que la persona tiene, con cuántos. */
  protected readonly resumen = computed(() =>
    TIPOS.map((t) => ({ ...t, total: this.movimientos().filter((m) => m.tipoMov === t.clave).length })).filter((t) => t.total),
  );

  /** Los movimientos ya llegan del más reciente al más antiguo. */
  protected readonly porAnio = computed(() => {
    const grupos: { anio: string; movimientos: Movimiento[] }[] = [];
    for (const m of this.movimientos()) {
      if (this.filtro() && m.tipoMov !== this.filtro()) continue;
      const anio = m.fecMov.slice(0, 4);
      const ultimo = grupos[grupos.length - 1];
      if (ultimo?.anio === anio) ultimo.movimientos.push(m);
      else grupos.push({ anio, movimientos: [m] });
    }
    return grupos;
  });

  protected readonly puedeCapturar: boolean;

  constructor(route: ActivatedRoute, servicio: MovimientosService, auth: AuthService) {
    this.puedeCapturar = ['administrador', 'capturista'].includes(auth.currentUser()?.rol ?? '');
    servicio.persona(Number(route.snapshot.paramMap.get('id'))).subscribe({
      next: (r) => {
        this.persona.set(r.persona);
        this.movimientos.set(r.movimientos);
      },
      error: () => this.error.set('No se pudo cargar la información de la persona.'),
    });
  }

  protected dia(fecha: string): string {
    return fecha.slice(8, 10);
  }

  protected mes(fecha: string): string {
    return MESES[Number(fecha.slice(5, 7)) - 1] ?? '';
  }
}
