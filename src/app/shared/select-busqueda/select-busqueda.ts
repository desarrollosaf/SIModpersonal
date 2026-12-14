import { Component, ElementRef, HostListener, computed, input, output, signal } from '@angular/core';

export interface OpcionSel {
  valor: unknown;
  etiqueta: string;
}

const sinAcentos = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Select con búsqueda: al hacer clic se abre la lista y se filtra mientras se escribe
 * (sin distinguir mayúsculas ni acentos). Pensado para catálogos largos, como los puestos.
 */
@Component({
  selector: 'app-select-busqueda',
  standalone: true,
  template: `
    <div class="sb" [class.sb--abierto]="abierto()">
      <input
        type="text"
        class="sb__input"
        autocomplete="off"
        role="combobox"
        [attr.aria-expanded]="abierto()"
        [class.is-invalid]="invalido()"
        [disabled]="deshabilitado()"
        [placeholder]="placeholder()"
        [value]="texto()"
        (focus)="abrir()"
        (click)="alHacerClic()"
        (input)="escribir($any($event.target).value)"
        (keydown)="teclear($event)"
      />
      <span class="sb__flecha" aria-hidden="true">▾</span>
      @if (abierto()) {
        <ul class="sb__lista" role="listbox">
          @for (o of filtradas(); track $index; let i = $index) {
            <li role="option" [class.sb__op--activa]="i === activa()" [class.sb__op--elegida]="o.valor === valor()" (mousedown)="elegir(o, $event)" (mouseenter)="activa.set(i)">
              {{ o.etiqueta }}
            </li>
          } @empty {
            <li class="sb__vacio">Sin resultados para "{{ texto() }}"</li>
          }
        </ul>
      }
    </div>
  `,
  styles: `
    :host { display: block; }
    .sb { position: relative; }
    .sb__input {
      width: 100%; min-width: 0; height: 44px; padding: 0 2rem 0 0.85rem;
      border: 1.5px solid var(--brand-border); border-radius: 12px; background: #f4f6f5;
      font-size: 0.9rem; color: var(--brand-ink); outline: none; font-family: inherit; text-overflow: ellipsis;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .sb__input:focus { border-color: var(--brand-primary); box-shadow: 0 0 0 3px var(--brand-primary-soft); }
    .sb__input:disabled { opacity: 0.65; cursor: not-allowed; }
    .sb__input.is-invalid { border-color: var(--brand-danger); background: var(--brand-danger-bg); }
    .sb__flecha { position: absolute; right: 0.8rem; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--brand-muted); font-size: 0.8rem; }
    .sb__lista {
      position: absolute; left: 0; right: 0; top: calc(100% + 4px); z-index: 30; margin: 0; padding: 0.3rem; list-style: none;
      max-height: 260px; overflow-y: auto; background: #fff; border: 1px solid var(--brand-border); border-radius: 12px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.14);
    }
    .sb__lista li { padding: 0.45rem 0.65rem; border-radius: 8px; font-size: 0.88rem; cursor: pointer; color: var(--brand-ink); }
    .sb__op--activa { background: var(--brand-primary-soft); }
    .sb__op--elegida { font-weight: 700; color: var(--brand-primary); }
    .sb__vacio { cursor: default !important; color: var(--brand-muted) !important; }
  `,
})
export class SelectBusqueda {
  /** Lista de textos o de {valor, etiqueta}. */
  readonly opciones = input<(string | OpcionSel)[]>([]);
  /** Valor elegido (null o '' = ninguno, a menos que exista una opción con ese valor). */
  readonly valor = input<unknown>('');
  readonly placeholder = input('Selecciona una opción');
  readonly invalido = input(false);
  readonly deshabilitado = input(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly valorChange = output<any>();

  protected readonly abierto = signal(false);
  protected readonly activa = signal(0);
  /** Lo que se está escribiendo; null = mostrar el valor elegido. */
  private readonly escrito = signal<string | null>(null);

  private readonly normalizadas = computed<OpcionSel[]>(() =>
    this.opciones().map((o) => (typeof o === 'string' ? { valor: o, etiqueta: o } : o)),
  );
  protected readonly texto = computed(() => this.escrito() ?? this.normalizadas().find((o) => o.valor === this.valor())?.etiqueta ?? '');
  protected readonly filtradas = computed(() => {
    const q = sinAcentos((this.escrito() ?? '').trim());
    const todas = this.normalizadas();
    return q ? todas.filter((o) => sinAcentos(o.etiqueta).includes(q)) : todas;
  });

  constructor(private readonly host: ElementRef<HTMLElement>) {}

  abrir(): void {
    if (this.deshabilitado()) return;
    this.escrito.set('');
    this.activa.set(0);
    this.abierto.set(true);
  }

  /** Tras elegir, el campo conserva el foco y ya no dispara `focus`: un clic vuelve a abrir la lista. */
  alHacerClic(): void {
    if (!this.abierto()) this.abrir();
  }

  escribir(texto: string): void {
    this.escrito.set(texto);
    this.activa.set(0);
    this.abierto.set(true);
  }

  elegir(opcion: OpcionSel, evento?: Event): void {
    evento?.preventDefault();
    this.valorChange.emit(opcion.valor);
    this.cerrar();
  }

  teclear(e: KeyboardEvent): void {
    const total = this.filtradas().length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.abierto.set(true);
      this.activa.update((i) => Math.min(i + 1, total - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.activa.update((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (this.abierto() && total) {
        e.preventDefault();
        this.elegir(this.filtradas()[this.activa()]);
      }
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      this.cerrar();
    }
  }

  /** Al salir se cierra y el texto vuelve al valor elegido (lo escrito sin elegir no cuenta). */
  @HostListener('focusout', ['$event'])
  alSalir(e: FocusEvent): void {
    if (!this.host.nativeElement.contains(e.relatedTarget as Node | null)) this.cerrar();
  }

  private cerrar(): void {
    this.abierto.set(false);
    this.escrito.set(null);
  }
}
