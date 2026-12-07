import { Component, OnDestroy, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { AuthService } from '../../../core/services/auth.service';
import { MovimientosService, Persona } from '../../../core/services/movimientos.service';
import { Paginador } from '../../../shared/tarjetas/paginador';
import { Regresar } from '../../../shared/regresar/regresar';

/** Consulta individual: busca personas de saf (activas o no); «Ver» abre sus movimientos. */
@Component({
  selector: 'app-movimientos-lista',
  standalone: true,
  imports: [RouterLink, FormsModule, Paginador, Regresar],
  templateUrl: './movimientos-lista.html',
  styleUrl: './movimientos-lista.scss',
})
export class MovimientosLista implements OnDestroy {
  protected readonly cargando = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly datos = signal<Persona[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly tamano = signal(25);
  protected readonly busqueda = signal('');
  protected readonly puedeCapturar;

  private readonly busquedaTexto$ = new Subject<string>();
  private readonly sub: Subscription;
  private consulta?: Subscription;

  constructor(
    private readonly movimientos: MovimientosService,
    authService: AuthService,
  ) {
    this.puedeCapturar = () => ['administrador', 'capturista'].includes(authService.currentUser()?.rol ?? '');
    this.sub = this.busquedaTexto$.pipe(debounceTime(350), distinctUntilChanged()).subscribe(() => {
      this.pagina.set(1);
      this.cargar();
    });
  }

  ngOnDestroy(): void {
    this.sub.unsubscribe();
    this.consulta?.unsubscribe();
  }

  buscar(texto: string): void {
    this.busqueda.set(texto);
    this.busquedaTexto$.next(texto.trim());
  }

  irAPagina(p: number): void {
    this.pagina.set(p);
    this.cargar();
  }

  cambiarTamano(t: number): void {
    this.tamano.set(t);
    this.pagina.set(1);
    this.cargar();
  }

  private cargar(): void {
    // Una respuesta anterior que llegue tarde no debe pisar a la nueva.
    this.consulta?.unsubscribe();
    this.error.set(null);
    // No se muestra a nadie hasta que se escribe qué buscar.
    if (!this.busqueda().trim()) {
      this.datos.set([]);
      this.total.set(0);
      this.cargando.set(false);
      return;
    }
    this.cargando.set(true);
    this.consulta = this.movimientos.personas(this.busqueda().trim(), this.pagina(), this.tamano()).subscribe({
      next: (r) => {
        this.datos.set(r.datos);
        this.total.set(r.total);
        this.cargando.set(false);
      },
      error: () => {
        this.error.set('No se pudo cargar la lista de personas.');
        this.cargando.set(false);
      },
    });
  }
}
