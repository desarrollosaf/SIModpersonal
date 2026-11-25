import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { InactivityService } from '../../core/services/inactivity.service';

interface NavChild {
  label: string;
  route?: string;
  children?: { label: string; route: string }[];
}

interface NavItem {
  label: string;
  route?: string;
  children?: NavChild[];
}

const MOVIMIENTOS: NavItem = {
  label: 'Movimientos',
  children: [
    { label: 'Captura de movimientos', route: '/movimientos/nuevo' },
    { label: 'Consulta individual', route: '/movimientos' },
    { label: 'Movimientos por periodo', route: '/consulta-periodo' },
    { label: 'Estatus de envío a nómina', route: '/validacion' },
    { label: 'Bitácora e histórico', route: '/bitacora' },
  ],
};

const CONSULTA: NavItem = {
  label: 'Consulta',
  children: [
    { label: 'Consulta individual', route: '/movimientos' },
    { label: 'Movimientos por periodo', route: '/consulta-periodo' },
    { label: 'Estatus de envío a nómina', route: '/validacion' },
    { label: 'Bitácora e histórico', route: '/bitacora' },
  ],
};

const ADMINISTRACION: NavItem = {
  label: 'Administración',
  children: [
    { label: 'Roles de usuario', route: '/administracion/roles' },
    { label: 'Puestos', route: '/administracion/catalogos/puestos' },
    { label: 'Percepciones y deducciones', route: '/administracion/catalogos/percepciones' },
    { label: 'Tabulador', route: '/administracion/catalogos/tabulador' },
    { label: 'Versiones del tabulador', route: '/administracion/catalogos/tabulador-versiones' },
    { label: 'Tipos de movimiento', route: '/administracion/catalogos/tipos-movimiento' },
    { label: 'Subtipos de movimiento', route: '/administracion/catalogos/subtipos-movimiento' },
    { label: 'Dependencias', route: '/administracion/catalogos/dependencias' },
    { label: 'Direcciones', route: '/administracion/catalogos/direcciones' },
    { label: 'Departamentos', route: '/administracion/catalogos/departamentos' },
  ],
};

function buildNav(rol: string): NavItem[] {
  switch (rol) {
    case 'administrador':
      return [MOVIMIENTOS, ADMINISTRACION];
    case 'capturista':
      return [MOVIMIENTOS];
    case 'consulta':
      return [CONSULTA];
    default:
      return [];
  }
}

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
})
export class Shell implements OnInit, OnDestroy {
  protected readonly user;
  /** Ruta actual: el botón Regresar no se muestra en el inicio. */
  protected readonly url;
  protected readonly enInicio;
  protected readonly nav;

  constructor(
    private readonly authService: AuthService,
    private readonly router: Router,
    protected readonly inactivity: InactivityService,
  ) {
    this.user = this.authService.currentUser;
    this.url = toSignal(
      this.router.events.pipe(filter((e) => e instanceof NavigationEnd), map(() => this.router.url)),
      { initialValue: this.router.url },
    );
    this.enInicio = computed(() => /^\/(home)?([?#].*)?$/.test(this.url()));
    this.nav = computed(() => buildNav(this.user()?.rol ?? 'usuario'));
  }

  ngOnInit(): void {
    this.inactivity.start();
  }

  ngOnDestroy(): void {
    this.inactivity.stop();
  }

  logout(): void {
    this.inactivity.stop();
    this.authService.logout();
    this.router.navigateByUrl('/login');
  }

  /** Submenú desplegado dentro de un menú. */
  protected readonly submenuAbierto = signal<string | null>(null);

  alternarSubmenu(evento: Event, label: string): void {
    evento.preventDefault();
    evento.stopPropagation();
    this.submenuAbierto.update((actual) => (actual === label ? null : label));
  }

  submenuVisible(child: NavChild): boolean {
    return (
      this.submenuAbierto() === child.label ||
      (child.children ?? []).some((c) => this.router.url.startsWith(c.route))
    );
  }

  cerrarMenuMovil(): void {
    const menu = document.getElementById('mainNav');
    if (!menu || !menu.classList.contains('show')) return;

    const bootstrapGlobal = (window as unknown as { bootstrap?: BootstrapGlobal }).bootstrap;
    bootstrapGlobal?.Collapse.getOrCreateInstance(menu).hide();
  }
}

interface BootstrapGlobal {
  Collapse: {
    getOrCreateInstance(element: Element): { hide(): void };
  };
}
