import { Component, OnDestroy, computed, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap, tap } from 'rxjs/operators';
import { BajasService, PersonalBaja } from '../../core/services/bajas.service';
import { ToastService } from '../../core/services/toast.service';

/**
 * Búsqueda y selección de personal activo (saf.s_usuario) que todavía no tiene baja.
 * Busca mientras se escribe (sin botón): espera un instante tras la última tecla y cancela
 * la búsqueda anterior si se sigue escribiendo.
 */
@Component({
  selector: 'app-seleccion-personal',
  standalone: true,
  imports: [FormsModule],
  styleUrl: './bajas.scss',
  template: `
    @if (!fijo()) {
      <div class="buscador">
        <input type="search" placeholder="Escribe el nombre, RFC o CURP…" [ngModel]="busqueda()" (ngModelChange)="escribir($event)" autocomplete="off" />
        @if (buscando()) { <span class="buscador__estado">Buscando…</span> }
      </div>
    }
    @if (lista().length) {
      <div class="tabla-wrap">
        <table class="tabla">
          <thead><tr><th></th><th>RFC</th><th>Nombre</th><th>Puesto</th>@if (adscripcion()) {<th>Adscripción</th>}</tr></thead>
          <tbody>
            @for (p of lista(); track p.id) {
              <tr [class.seleccionada]="seleccion().has(p.id)">
                <td><input type="checkbox" [checked]="seleccion().has(p.id)" [disabled]="fijo()" (change)="alternar(p, $any($event.target).checked)" /></td>
                <td>{{ p.rfc }}</td>
                <td>{{ p.nombre }}</td>
                <td>{{ p.puesto }}</td>
                @if (adscripcion()) {<td class="chica">{{ p.adscripcion }}</td>}
              </tr>
            }
          </tbody>
        </table>
      </div>
      @if (!unico()) { <p class="hint">{{ seleccion().size }} seleccionada(s)</p> }
    } @else if (fijo()) {
      <p class="vacio">La persona consultada no está disponible para este movimiento (revisa si ya tiene una baja registrada).</p>
    } @else if (yaBuscado() && !buscando()) {
      <p class="vacio">Sin resultados. Solo aparece el personal activo que todavía no tiene una baja registrada.</p>
    } @else if (!buscando()) {
      <p class="hint">Escribe al menos 2 letras para buscar.</p>
    }
  `,
})
export class SeleccionPersonal implements OnDestroy {
  /** Persona que ya viene marcada (al llegar desde su consulta). */
  readonly inicial = input<PersonalBaja | null>(null);
  /** El movimiento es de esa persona: no se puede buscar ni elegir a nadie más. */
  readonly fijo = input(false);
  /** Ids de s_usuario seleccionados. */
  readonly seleccionChange = output<number[]>();
  /** Con `unico` solo se puede elegir a una persona (promoción): se elige con un clic y se emite aquí. */
  /** Muestra la columna con la adscripción de cada persona. */
  readonly adscripcion = input(true);
  readonly unico = input(false);
  readonly elegido = output<PersonalBaja | null>();

  protected readonly busqueda = signal('');
  protected readonly buscando = signal(false);
  protected readonly yaBuscado = signal(false);
  protected readonly resultados = signal<PersonalBaja[]>([]);
  protected readonly seleccion = signal<Set<number>>(new Set());
  /** Lo ya elegido se conserva aunque la búsqueda siguiente no lo traiga. */
  private readonly elegidas = signal<Map<number, PersonalBaja>>(new Map());

  /** Elegidas que ya no están en los resultados (arriba) y los resultados. */
  protected readonly lista = computed(() => {
    const enResultados = new Set(this.resultados().map((p) => p.id));
    const aparte = [...this.elegidas().values()].filter((p) => !enResultados.has(p.id));
    return [...aparte, ...this.resultados()];
  });

  private readonly texto$ = new Subject<string>();
  private readonly sub: Subscription;

  constructor(private readonly bajas: BajasService, private readonly toast: ToastService) {
    this.sub = this.texto$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        tap((q) => this.buscando.set(q.trim().length >= 2)),
        switchMap((q) =>
          q.trim().length < 2
            ? of<PersonalBaja[]>([])
            : this.bajas.personal(q.trim()).pipe(
                catchError(() => {
                  this.toast.error('No se pudo buscar.');
                  return of<PersonalBaja[]>([]);
                }),
              ),
        ),
      )
      .subscribe((r) => {
        this.resultados.set(r);
        this.yaBuscado.set(this.busqueda().trim().length >= 2);
        this.buscando.set(false);
      });

    // La persona de la consulta puede llegar después de pintar el componente. Se avisa al formulario
    // en diferido, para no cambiar sus datos a media actualización.
    effect(() => {
      const p = this.inicial();
      if (p) queueMicrotask(() => this.alternar(p, true));
    });
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
  }

  escribir(texto: string): void {
    this.busqueda.set(texto);
    this.texto$.next(texto);
  }

  alternar(p: PersonalBaja, marcado: boolean): void {
    // En modo único, marcar a otra persona reemplaza la elección anterior.
    const ids = this.unico() ? new Set<number>() : new Set(this.seleccion());
    const personas = this.unico() ? new Map<number, PersonalBaja>() : new Map(this.elegidas());
    if (marcado) { ids.add(p.id); personas.set(p.id, p); } else { ids.delete(p.id); personas.delete(p.id); }
    this.seleccion.set(ids);
    this.elegidas.set(personas);
    this.seleccionChange.emit([...ids]);
    this.elegido.emit([...personas.values()][0] ?? null);
  }

  /** Quita de la lista a las personas ya guardadas y vacía la selección. */
  limpiar(): void {
    const marcados = this.seleccion();
    this.resultados.update((r) => r.filter((p) => !marcados.has(p.id)));
    this.seleccion.set(new Set());
    this.elegidas.set(new Map());
    this.seleccionChange.emit([]);
  }
}
