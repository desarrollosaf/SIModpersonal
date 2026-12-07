import { Component, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Movimiento } from '../../core/services/movimientos.service';
import { DetalleMovimiento } from '../detalle-movimiento/detalle-movimiento';

/** Tabla de movimientos compartida por la consulta individual y la consulta por periodo. */
@Component({
  selector: 'app-tabla-movimientos',
  standalone: true,
  imports: [RouterLink, DetalleMovimiento],
  template: `
    <div class="tabla-wrap">
      <table class="tabla">
        <thead>
          <tr>
            <th>Folio</th>
            <th>Fecha</th>
            <th>Qna</th>
            <th>Movimiento</th>
            <th>Nombre</th>
            <th>CURP</th>
            <th>Adscripción</th>
            <th>Puesto</th>
            @if (mostrarEstado()) {
              <th>Estado</th>
            }
            <th class="th-acc"></th>
          </tr>
        </thead>
        <tbody>
          @for (m of movimientos(); track m.folio || 'B' + m.id) {
            <tr>
              <td>
                @if (m.esBaja) {
                  <span class="sin-folio" title="Baja del concentrado: no tiene folio">—</span>
                } @else {
                  <a [routerLink]="['/movimientos', m.folio]" class="folio">{{ m.folio.slice(0, 4) }}-{{ m.folio.slice(4) }}</a>
                }
              </td>
              <td>{{ m.fecMov }}</td>
              <td class="centro">{{ m.noQna }}</td>
              <td>
                <span class="chip chip--{{ m.tipoMov }}">{{ m.tipoMovNombre }}</span>
                <small>{{ m.subtipoMovNombre }}</small>
              </td>
              <td>{{ m.nombre }}</td>
              <td class="mono">{{ m.curp }}</td>
              <td>{{ m.adscripcion }}</td>
              <td>{{ m.puesto }}</td>
              @if (mostrarEstado()) {
              <td>
                @if (m.estatus === 1) {
                  <span class="estado estado--t">Enviado a nómina (1)</span>
                } @else {
                  <span class="estado estado--s" [title]="m.estatusMotivo || ''">Pendiente por enviar (0)</span>
                }
              </td>
              }
              <td class="acciones">
                @if (m.esBaja) {
                  <a routerLink="/validacion" class="accion" title="Ir a Estatus de envío a nómina">
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 6 9 17l-5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
                    <span>Validación</span>
                  </a>
                } @else if (m.transmitido) {
                  <button type="button" class="accion accion--ver" title="Consultar los datos del movimiento" (click)="detalle.set(m.folio)">
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12c1.7-3 5-7 9-7s7.3 4 9 7c-1.7 3-5 7-9 7s-7.3-4-9-7Z" stroke="currentColor" stroke-width="1.7" /><circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.7" /></svg>
                    <span>Ver</span>
                  </button>
                } @else {
                  <a [routerLink]="['/movimientos', m.folio]" class="accion" title="Abrir el movimiento para consultarlo o modificarlo">
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 0 0-3-3L5 17v3ZM14 7l3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></svg>
                    <span>Abrir</span>
                  </a>
                }
              </td>
            </tr>
          } @empty {
            <tr>
              <td [attr.colspan]="mostrarEstado() ? 10 : 9" class="vacio">Sin movimientos para los filtros elegidos.</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
    @if (detalle()) {
      <app-detalle-movimiento [folio]="detalle()" (cerrar)="detalle.set('')" />
    }
  `,
  styles: `
    .tabla-wrap { overflow-x: auto; border: 1px solid var(--brand-border); border-radius: 14px; }
    .tabla { width: 100%; border-collapse: collapse; font-size: 0.85rem; background: #fff; }
    th { padding: 0.7rem 0.85rem; text-align: left; font-size: 0.74rem; letter-spacing: 0.03em; text-transform: uppercase; color: var(--brand-muted); border-bottom: 1px solid var(--brand-border); white-space: nowrap; }
    td { padding: 0.65rem 0.85rem; border-bottom: 1px solid #f1eff0; color: var(--brand-ink); vertical-align: top; }
    tr:last-child td { border-bottom: none; }
    .centro { text-align: center; }
    .mono { font-family: ui-monospace, Menlo, monospace; font-size: 0.8rem; }
    .sin-folio { color: var(--brand-muted); }
    .folio { font-weight: 700; color: var(--brand-primary); text-decoration: none; }
    td small { display: block; margin-top: 0.2rem; color: var(--brand-muted); font-size: 0.74rem; }
    .chip { display: inline-block; padding: 0.15rem 0.55rem; border-radius: 999px; font-size: 0.72rem; font-weight: 700; background: #eee; }
    .chip--A { background: #e4f3d4; color: #3b6b12; }
    .chip--B { background: #fdecea; color: #8f1f19; }
    .chip--P { background: #e8eefc; color: #2c4a9a; }
    .chip--T { background: #fff3d6; color: #8a5a00; }
    .chip--L { background: #efe6f7; color: #5b2a86; }
    .estado { font-size: 0.74rem; font-weight: 600; }
    .estado--t { color: #3b6b12; } .estado--s { color: #2c4a9a; } .estado--n { color: #8a5a00; }
    .th-acc { width: 1%; }
    .acciones { white-space: nowrap; text-align: right; }
    .accion {
      cursor: pointer; font-family: inherit; display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.4rem 0.8rem; border-radius: 999px; font-size: 0.8rem; font-weight: 700;
      color: var(--brand-primary); text-decoration: none !important; border: 1.5px solid var(--brand-primary-soft); background: var(--brand-primary-soft);
      transition: background 0.15s, color 0.15s, border-color 0.15s;
      svg { width: 15px; height: 15px; }
      &:hover { background: var(--brand-primary); border-color: var(--brand-primary); color: #fff; }
    }
    .accion--ver { color: var(--brand-ink); background: #f4f6f5; border-color: var(--brand-border); &:hover { background: var(--brand-ink); border-color: var(--brand-ink); color: #fff; } }
    .vacio { padding: 2rem; text-align: center; color: var(--brand-muted); }
  `,
})
export class TablaMovimientos {
  readonly movimientos = input<Movimiento[]>([]);
  /** Muestra la columna con el estado de la documentación / envío. */
  readonly mostrarEstado = input(true);
  readonly abrir = output<string>();
  /** Folio que se está consultando en el modal ('' = cerrado). */
  protected readonly detalle = signal('');
}
