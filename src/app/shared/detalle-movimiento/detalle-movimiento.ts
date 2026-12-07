import { Component, HostListener, OnInit, computed, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Movimiento, MovimientosService } from '../../core/services/movimientos.service';

const FORMAS: Record<string, string> = { C: 'Confianza', B: 'Base', S: 'Supernumerario', T: 'Tiempo determinado', O: 'Obra terminada' };
const NOMINAS: Record<string, string> = { D: 'Central', P: 'Central', H: 'Honorarios' };
const HORARIOS: Record<string, string> = { O: 'Ordinario', E: 'Extraordinario', V: 'Vigilante' };

interface Seccion {
  titulo: string;
  campos: { etiqueta: string; valor: string; ancho?: boolean }[];
}

const fecha = (f: string | null | undefined) => (f ? f.slice(0, 10).split('-').reverse().join('/') : '');
const unir = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(' / ');

/** Modal de consulta (solo lectura) de un movimiento. Los campos sin dato no se muestran. */
@Component({
  selector: 'app-detalle-movimiento',
  standalone: true,
  imports: [DecimalPipe, RouterLink],
  template: `
    <div class="dm-fondo" (click)="cerrar.emit()">
      <div class="dm-ventana" role="dialog" aria-modal="true" aria-label="Datos del movimiento" (click)="$event.stopPropagation()">
        <header>
          <div>
            <h2>{{ mov() ? mov()!.tipoMovNombre + ' · ' + mov()!.subtipoMovNombre : 'Movimiento' }}</h2>
            <p>Folio {{ folio().slice(0, 4) }}-{{ folio().slice(4) }}@if (mov(); as m) { · {{ m.nombre }} }</p>
          </div>
          <button type="button" class="equis" aria-label="Cerrar" (click)="cerrar.emit()">✕</button>
        </header>

        <div class="contenido">
          @if (error()) {
            <p class="error">{{ error() }}</p>
          } @else if (mov()) {
            @for (s of secciones(); track s.titulo) {
              <h3>{{ s.titulo }}</h3>
              <dl>
                @for (c of s.campos; track c.etiqueta) {
                  <div [class.ancho]="c.ancho"><dt>{{ c.etiqueta }}</dt><dd>{{ c.valor }}</dd></div>
                }
              </dl>
            }
            @if (mov()!.percepciones?.length) {
              <h3>Percepciones</h3>
              <table>
                <thead><tr><th>Cve.</th><th>Concepto</th><th class="der">Importe</th></tr></thead>
                <tbody>
                  @for (p of mov()!.percepciones; track $index) {
                    <tr><td>{{ p.cve }}</td><td>{{ p.descripcion || '—' }}</td><td class="der">{{ p.importe | number: '1.2-2' }}</td></tr>
                  }
                </tbody>
                <tfoot><tr><td colspan="2" class="der">Total</td><td class="der">{{ mov()!.totalPercepciones | number: '1.2-2' }}</td></tr></tfoot>
              </table>
            }
          } @else {
            <p class="cargando">Cargando…</p>
          }
        </div>

        <footer>
          <a class="enlace" [routerLink]="['/movimientos', folio()]">Abrir en el formulario</a>
          <button type="button" class="boton" (click)="cerrar.emit()">Cerrar</button>
        </footer>
      </div>
    </div>
  `,
  styles: `
    .dm-fondo { position: fixed; inset: 0; z-index: 1100; display: grid; place-items: center; padding: 1rem; background: rgba(0, 0, 0, 0.45); }
    .dm-ventana { display: flex; flex-direction: column; width: min(820px, 100%); max-height: 90vh; overflow: hidden; background: #fff; border-radius: 16px; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25); }
    header, footer { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 1rem 1.4rem; }
    header { border-bottom: 1px solid var(--brand-border); }
    footer { border-top: 1px solid var(--brand-border); }
    h2 { margin: 0; font-size: 1.15rem; color: var(--brand-ink); }
    header p { margin: 0.25rem 0 0; color: var(--brand-muted); font-size: 0.88rem; }
    .equis { border: none; background: #f4f6f5; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; }
    .contenido { overflow-y: auto; padding: 0.4rem 1.4rem 1.2rem; }
    h3 { margin: 1rem 0 0.6rem; font-size: 0.8rem; letter-spacing: 0.05em; text-transform: uppercase; color: var(--brand-primary); }
    dl { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.75rem 1rem; margin: 0; }
    dl .ancho { grid-column: 1 / -1; }
    dt { font-size: 0.72rem; color: var(--brand-muted); }
    dd { margin: 0.15rem 0 0; font-size: 0.9rem; color: var(--brand-ink); overflow-wrap: anywhere; }
    table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
    th, td { padding: 0.45rem 0.6rem; text-align: left; border-bottom: 1px solid #f1eff0; }
    th { font-size: 0.72rem; text-transform: uppercase; color: var(--brand-muted); }
    tfoot td { font-weight: 700; }
    .der { text-align: right; }
    .enlace { font-size: 0.85rem; font-weight: 700; color: var(--brand-primary); text-decoration: none; }
    .boton { padding: 0.5rem 1.4rem; border: none; border-radius: 999px; background: var(--brand-primary); color: #fff; font-weight: 700; cursor: pointer; }
    .error { color: var(--brand-danger); }
    .cargando { color: var(--brand-muted); }
  `,
})
export class DetalleMovimiento implements OnInit {
  readonly folio = input.required<string>();
  readonly cerrar = output<void>();

  protected readonly mov = signal<Movimiento | null>(null);
  protected readonly error = signal('');

  protected readonly secciones = computed<Seccion[]>(() => {
    const m = this.mov();
    if (!m) return [];
    const c = (etiqueta: string, valor: string | number | null | undefined, ancho = false) => ({ etiqueta, valor: valor == null ? '' : `${valor}`, ancho });
    const todas: Seccion[] = [
      {
        titulo: 'Movimiento',
        campos: [
          c('Fecha del movimiento', fecha(m.fecMov)), c('Quincena', m.noQna),
          c('Estatus', m.estatus === 1 ? 'Enviado a nómina' : 'Pendiente por enviar'),
          c(m.tipoMov === 'L' ? 'Inicio de la licencia' : 'A partir de', fecha(m.fAlta)),
          c(m.tipoMov === 'L' ? 'Fin de la licencia' : 'Fecha de término', fecha(m.fTerm)),
        ],
      },
      { titulo: 'Persona', campos: [c('CURP', m.curp), c('RFC', `${m.rfc ?? ''}${m.homoclave ?? ''}`)] },
      {
        titulo: 'Adscripción',
        campos: [
          c('Adscripción', m.adscripcion, true),
          c('Adscripción anterior', unir(m.dependenciaAnt, m.direccionAnt, m.departamentoAnt), true),
        ],
      },
      {
        titulo: 'Puesto y contratación',
        campos: [
          c('Puesto', m.puesto), c('Clave de puesto', m.puestoClave), c('Nivel', m.nivel), c('Rango', m.rango || ''),
          c('Forma de contratación', FORMAS[m.tipCon ?? ''] ?? m.tipCon), c('Tipo de nómina', NOMINAS[m.tipoNomina] ?? m.tipoNomina),
          c('En sustitución de', m.sustituidoNombre || m.reemp, true),
        ],
      },
      {
        titulo: 'Horario y banco',
        campos: [
          c('Horario', HORARIOS[m.horario ?? ''] ?? m.horario), c('H. matutino', m.hMat), c('H. vespertino', m.hVes),
          c('Tarjeta de asistencia', m.tarj == null ? '' : m.tarj === 1 ? 'Sí' : m.tarj === 0 ? 'No' : m.tarj),
          c('Cuenta bancaria', m.ctaBan),
        ],
      },
      { titulo: 'Observaciones', campos: [c('Observaciones', m.obs, true)] },
    ];
    return todas.map((s) => ({ ...s, campos: s.campos.filter((x) => x.valor !== '') })).filter((s) => s.campos.length);
  });

  constructor(private readonly movimientos: MovimientosService) {}

  ngOnInit(): void {
    this.movimientos.obtener(this.folio()).subscribe({
      next: (m) => this.mov.set(m),
      error: () => this.error.set('No se pudo cargar el movimiento.'),
    });
  }

  @HostListener('document:keydown.escape')
  alEscape(): void {
    this.cerrar.emit();
  }
}
