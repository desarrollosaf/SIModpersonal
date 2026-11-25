import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import Swal from 'sweetalert2';
import {
  CambioHistorial, CampoCatalogo, CatalogosAdminService, FilaCatalogo, MetaCatalogo,
} from '../../../core/services/catalogos-admin.service';
import { ToastService } from '../../../core/services/toast.service';
import { Paginador } from '../../../shared/tarjetas/paginador';
import { Regresar } from '../../../shared/regresar/regresar';
import { OpcionSel, SelectBusqueda } from '../../../shared/select-busqueda/select-busqueda';

type Valor = string | number | null;

/** Pantalla única de administración: se arma a partir de la descripción (meta) que da el backend para cada catálogo. */
@Component({
  selector: 'app-catalogo-admin',
  standalone: true,
  imports: [FormsModule, DatePipe, Paginador, Regresar, SelectBusqueda],
  templateUrl: './catalogo-admin.html',
  styleUrl: './catalogo-admin.scss',
})
export class CatalogoAdmin implements OnInit, OnDestroy {
  protected readonly SI_NO: OpcionSel[] = [{ valor: 1, etiqueta: 'Sí' }, { valor: 0, etiqueta: 'No' }];

  protected readonly catalogo = signal('');
  protected readonly meta = signal<MetaCatalogo | null>(null);
  protected readonly filas = signal<FilaCatalogo[]>([]);
  protected readonly total = signal(0);
  protected readonly pagina = signal(1);
  protected readonly tamano = signal(20);
  protected readonly busqueda = signal('');
  protected readonly filtros = signal<Record<string, string>>({});
  protected readonly cargando = signal(true);
  protected readonly error = signal('');

  // Formulario (alta / edición)
  protected readonly formAbierto = signal(false);
  protected readonly editando = signal<FilaCatalogo | null>(null);
  protected readonly datos = signal<Record<string, Valor>>({});
  protected readonly guardando = signal(false);
  protected readonly errores = signal<string[]>([]);

  // Historial
  protected readonly historialDe = signal<FilaCatalogo | null>(null);
  protected readonly historial = signal<CambioHistorial[]>([]);

  protected readonly columnas = computed(() => (this.meta()?.campos ?? []).filter((c) => !c.ocultarEnTabla));
  protected readonly camposFiltro = computed(() => {
    const m = this.meta();
    return (m?.filtros ?? []).map((n) => m!.campos.find((c) => c.nombre === n)).filter((c): c is CampoCatalogo => !!c);
  });
  private readonly opcionesDe = computed(() => {
    const m = new Map<string, OpcionSel[]>();
    for (const c of this.meta()?.campos ?? []) {
      if (c.tipo === 'bool') m.set(c.nombre, this.SI_NO);
      else if (c.opciones) m.set(c.nombre, c.opciones.map((o) => ({ valor: o.valor, etiqueta: o.etiqueta })));
    }
    return m;
  });

  private readonly texto$ = new Subject<string>();
  private readonly subs = new Subscription();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly api: CatalogosAdminService,
    private readonly toast: ToastService,
  ) {}

  ngOnInit(): void {
    this.subs.add(
      this.route.paramMap.subscribe((p) => {
        this.catalogo.set(p.get('catalogo') ?? '');
        this.meta.set(null);
        this.busqueda.set('');
        this.filtros.set({});
        this.pagina.set(1);
        this.cerrarForm();
        this.api.meta(this.catalogo()).subscribe({
          next: (m) => { this.meta.set(m); this.cargar(); },
          error: () => { this.cargando.set(false); this.error.set('No se pudo cargar el catálogo.'); },
        });
      }),
    );
    this.subs.add(
      this.texto$.pipe(debounceTime(300), distinctUntilChanged()).subscribe(() => { this.pagina.set(1); this.cargar(); }),
    );
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set('');
    this.api.listar(this.catalogo(), { search: this.busqueda().trim(), page: this.pagina(), limit: this.tamano(), filtros: this.filtros() }).subscribe({
      next: (r) => { this.filas.set(r.filas); this.total.set(r.total); this.cargando.set(false); },
      error: () => { this.cargando.set(false); this.error.set('No se pudo cargar la información.'); },
    });
  }

  buscar(texto: string): void {
    this.busqueda.set(texto);
    this.texto$.next(texto.trim());
  }

  filtrar(campo: string, valor: unknown): void {
    this.filtros.update((f) => ({ ...f, [campo]: valor === null || valor === undefined ? '' : String(valor) }));
    this.pagina.set(1);
    this.cargar();
  }

  opcionesFiltro(c: CampoCatalogo): OpcionSel[] {
    return [{ valor: '', etiqueta: 'Todos' }, ...(this.opcionesDe().get(c.nombre) ?? [])];
  }

  opciones(c: CampoCatalogo): OpcionSel[] {
    return this.opcionesDe().get(c.nombre) ?? [];
  }

  mostrar(fila: FilaCatalogo, c: CampoCatalogo): string {
    const v = fila[c.nombre];
    if (v === null || v === undefined || v === '') return '—';
    const op = this.opcionesDe().get(c.nombre)?.find((o) => String(o.valor) === String(v));
    if (op) return op.etiqueta;
    if (c.tipo === 'decimal') return Number(v).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
    return String(v);
  }

  inactiva(fila: FilaCatalogo): boolean {
    return this.meta()?.borradoLogico === true && Number(fila[this.meta()!.campoActivo]) === 0;
  }

  // ───────── formulario ─────────
  nuevo(): void {
    const base: Record<string, Valor> = {};
    for (const c of this.meta()?.campos ?? []) base[c.nombre] = c.tipo === 'bool' ? (c.nombre === this.meta()!.campoActivo ? 1 : 0) : null;
    // Con un filtro elegido el alta ya nace en esa selección (ej. versión del tabulador).
    for (const [k, v] of Object.entries(this.filtros())) if (v !== '') base[k] = isNaN(Number(v)) ? v : Number(v);
    this.editando.set(null);
    this.datos.set(base);
    this.errores.set([]);
    this.formAbierto.set(true);
  }

  editar(fila: FilaCatalogo): void {
    const d: Record<string, Valor> = {};
    for (const c of this.meta()?.campos ?? []) d[c.nombre] = fila[c.nombre] ?? null;
    this.editando.set(fila);
    this.datos.set(d);
    this.errores.set([]);
    this.formAbierto.set(true);
  }

  cerrarForm(): void {
    this.formAbierto.set(false);
    this.editando.set(null);
  }

  /** Ocupan toda la fila: textos largos y selects cuyas opciones son nombres largos. */
  ancho(c: CampoCatalogo): boolean {
    if (c.tipo === 'texto') return (c.max ?? 0) >= 60;
    if (c.tipo === 'select') return (c.opciones ?? []).some((o) => o.etiqueta.length > 28);
    return false;
  }

  poner(nombre: string, valor: unknown): void {
    this.datos.update((d) => ({ ...d, [nombre]: valor as Valor }));
  }

  guardar(): void {
    if (this.guardando()) return;
    const m = this.meta()!;
    const d = this.datos();
    const faltan = m.campos
      .filter((c) => c.requerido && !(this.editando() && c.soloAlta) && (d[c.nombre] === null || d[c.nombre] === '' || d[c.nombre] === undefined))
      .map((c) => `${c.etiqueta} es obligatorio`);
    if (faltan.length) { this.errores.set(faltan); return; }

    this.guardando.set(true);
    this.errores.set([]);
    const e = this.editando();
    const peticion = e ? this.api.actualizar(this.catalogo(), e._id, d) : this.api.crear(this.catalogo(), d);
    peticion.subscribe({
      next: () => {
        this.guardando.set(false);
        this.toast.success(e ? 'Cambios guardados.' : 'Registro creado.');
        this.cerrarForm();
        this.cargar();
      },
      error: (err: HttpErrorResponse) => {
        this.guardando.set(false);
        const msg = err.error?.message;
        this.errores.set(Array.isArray(msg) ? msg : [msg ?? 'No se pudo guardar.']);
      },
    });
  }

  alternarActivo(fila: FilaCatalogo): void {
    const activar = this.inactiva(fila);
    this.api.actualizar(this.catalogo(), fila._id, { [this.meta()!.campoActivo]: activar ? 1 : 0 }).subscribe({
      next: () => { this.toast.success(activar ? 'Registro reactivado.' : 'Registro desactivado.'); this.cargar(); },
      error: (err: HttpErrorResponse) => this.toast.error(err.error?.message ?? 'No se pudo cambiar el estado.'),
    });
  }

  eliminar(fila: FilaCatalogo): void {
    const m = this.meta()!;
    const col = m.campos.find((c) => c.tipo === 'texto') ?? m.campos[0];
    Swal.fire({
      title: '¿Eliminar el registro?',
      text: `${this.mostrar(fila, col)} se eliminará de forma definitiva.`,
      icon: 'warning',
      showCancelButton: true,
      reverseButtons: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: 'var(--brand-primary)',
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.api.eliminar(this.catalogo(), fila._id).subscribe({
        next: () => {
          this.toast.success('Registro eliminado.');
          if (this.filas().length === 1 && this.pagina() > 1) this.pagina.update((p) => p - 1);
          this.cargar();
        },
        error: (err: HttpErrorResponse) => this.toast.error(err.error?.message ?? 'No se pudo eliminar.'),
      });
    });
  }

  verHistorial(fila: FilaCatalogo): void {
    this.historialDe.set(fila);
    this.historial.set([]);
    this.api.historial(this.catalogo(), fila._id).subscribe({
      next: (h) => this.historial.set(h),
      error: () => this.toast.error('No se pudo cargar el historial.'),
    });
  }

  nombreCampo(h: CambioHistorial): string {
    if (!h.campo) return '—';
    const m = this.meta()?.campos.find((c) => c.nombre === h.campo || c.nombre === `${h.campo}_${h.rango}`);
    return m?.etiqueta ?? h.campo;
  }
}
