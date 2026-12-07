import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Botón "Regresar" (al inicio, salvo que se indique otro destino); va en la misma línea que el título. */
@Component({
  selector: 'app-regresar',
  standalone: true,
  imports: [RouterLink],
  template: `
    <a class="btn btn--outline" [routerLink]="destino()">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M15 6l-6 6 6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>Regresar</span>
    </a>
  `,
})
export class Regresar {
  readonly destino = input('/home');
}
