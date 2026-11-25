import { Component, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import Swal from 'sweetalert2';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { BajasService } from '../../core/services/bajas.service';
import { ConcentradoValidacion, FilaValidacion, ResultadoSaf, ValidacionService } from '../../core/services/validacion.service';
import { OpcionSel, SelectBusqueda } from '../../shared/select-busqueda/select-busqueda';
import { QUINCENAS, quincenaActual } from '../bajas/quincenas';
import { Regresar } from '../../shared/regresar/regresar';

/** Estatus de envío a nómina de todos los movimientos: el sistema de nómina toma los pendientes por API y los confirma. */
@Component({
  selector: 'app-validacion',
  standalone: true,
  imports: [FormsModule, RouterLink, SelectBusqueda, Regresar],
  templateUrl: './validacion.html',
  styleUrl: '../bajas/bajas.scss',
})
export class Validacion implements OnInit {
  protected readonly quincenas = QUINCENAS;
  protected readonly opcQuincenas: OpcionSel[] = QUINCENAS.map((q) => ({ valor: q.numero, etiqueta: q.etiqueta }));
  protected readonly esAdmin: boolean;
  protected readonly puedeCancelar: boolean;

  protected readonly anio = signal(new Date().getFullYear());
  protected readonly noQna = signal(quincenaActual());
  protected readonly cargando = signal(false);
  protected readonly trabajando = signal(false);
  protected readonly datos = signal<ConcentradoValidacion | null>(null);

  /** 'quincena' = lo de la quincena elegida; 'pendientes' = todo lo que falta por enviar, de cualquier quincena. */
  protected readonly vista = signal<'quincena' | 'pendientes'>('quincena');
  protected readonly pendientes = signal<ConcentradoValidacion | null>(null);
  /** Altas ya enviadas a nómina que falta registrar en saf (s_usuario y s_users). */
  protected readonly safPendientes = signal(0);
  protected readonly totalPendientes = computed(() => this.pendientes()?.filas.length ?? 0);
  protected readonly datosVista = computed(() => (this.vista() === 'pendientes' ? this.pendientes() : this.datos()));

  protected readonly resumen = computed(() => this.datosVista()?.resumen ?? { pendiente: 0, enviado: 0 });

  constructor(
    private readonly validacion: ValidacionService,
    private readonly bajas: BajasService,
    private readonly toast: ToastService,
    authService: AuthService,
  ) {
    const rol = authService.currentUser()?.rol ?? 'usuario';
    this.esAdmin = rol === 'administrador';
    this.puedeCancelar = ['administrador', 'capturista'].includes(rol);
  }

  ngOnInit(): void {
    this.cargar();
  }

  /** Muestra u oculta la lista de pendientes de todas las quincenas. */
  alternarPendientes(): void {
    this.vista.update((v) => (v === 'pendientes' ? 'quincena' : 'pendientes'));
    this.cargar();
  }

  /** Desde la lista de pendientes, abre la quincena de esa fila. */
  irAQuincena(f: FilaValidacion): void {
    this.anio.set(f.anio);
    this.noQna.set(f.noQna);
    this.vista.set('quincena');
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    // El contador del botón se mantiene al día después de cada cambio.
    this.validacion.pendientes().subscribe({ next: (p) => this.pendientes.set(p), error: () => undefined });
    this.validacion.pendientesSaf().subscribe({ next: (r) => this.safPendientes.set(r.pendientes), error: () => undefined });
    this.validacion.listar(this.anio(), this.noQna()).subscribe({
      next: (d) => { this.datos.set(d); this.cargando.set(false); },
      error: (err: HttpErrorResponse) => {
        this.cargando.set(false);
        this.toast.error(err.error?.message ?? 'No se pudo cargar la quincena.');
      },
    });
  }

  cancelarBaja(f: FilaValidacion): void {
    if (f.id == null) return;
    Swal.fire({
      title: '¿Cancelar la baja?',
      text: `${f.nombre} (${f.rfc}) saldrá del concentrado de la quincena.`,
      icon: 'warning',
      showCancelButton: true,
      reverseButtons: true,
      confirmButtonText: 'Sí, cancelar',
      cancelButtonText: 'No',
      confirmButtonColor: 'var(--brand-primary)',
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.bajas.cancelar(f.id!).subscribe({
        next: () => { this.toast.success('Baja cancelada.'); this.cargar(); },
        error: (err: HttpErrorResponse) => this.toast.error(err.error?.message ?? 'No se pudo cancelar.'),
      });
    });
  }

  /** Informa cuántas altas se registraron en saf y cuáles fallaron (esas quedan pendientes de reintento). */
  private avisarSaf(saf: ResultadoSaf): void {
    if (saf.registradas) this.toast.success(`${saf.registradas} persona(s) registrada(s) en saf.`);
    if (saf.transferidas) this.toast.success(`${saf.transferidas} transferencia(s) aplicada(s) en saf.`);
    if (saf.yaExistian) this.toast.info(`${saf.yaExistian} ya existía(n) en saf: no se duplicaron.`);
    if (saf.errores.length) {
      this.toast.error(`No se pudo registrar en saf: ${saf.errores.map((e) => `${e.folio} (${e.mensaje})`).join('; ')}. Usa "Reintentar en saf".`);
    }
  }

  /** Vuelve a registrar en saf las altas que quedaron pendientes o con error. */
  reintentarSaf(): void {
    this.trabajando.set(true);
    this.validacion.reintentarSaf().subscribe({
      next: (saf) => {
        this.trabajando.set(false);
        this.avisarSaf(saf);
        this.cargar();
      },
      error: (err: HttpErrorResponse) => {
        this.trabajando.set(false);
        this.toast.error(err.error?.message ?? 'No se pudo registrar en saf.');
      },
    });
  }
}
