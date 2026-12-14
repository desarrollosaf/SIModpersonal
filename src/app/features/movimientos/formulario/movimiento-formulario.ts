import { datosDeCurp, errorDeCurp } from '../../../shared/utils/curp';
import { Component, computed, effect, signal, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import Swal from 'sweetalert2';
import { AuthService } from '../../../core/services/auth.service';
import {
  OpcionCatalogo, CatalogosFijos, CatalogosService, CatPercepcion, EmpleadoBusqueda, Puesto, TipoMovimiento,
} from '../../../core/services/catalogos.service';
import { GuardarMovimiento, Movimiento, MovimientosService, Percepcion, ResultadoRenapo, ResultadoRfc, Persona } from '../../../core/services/movimientos.service';
import { ToastService } from '../../../core/services/toast.service';
import { BajasService, PersonalBaja } from '../../../core/services/bajas.service';
import { PanelBajas } from '../../bajas/panel-bajas';
import { OpcionSel, SelectBusqueda } from '../../../shared/select-busqueda/select-busqueda';
import { Regresar } from '../../../shared/regresar/regresar';
import { SeleccionPersonal } from '../../bajas/seleccion-personal';

type Campo =
  | 'rfc' | 'nombre' | 'curp' | 'ads' | 'nivel' | 'puesto' | 'rango' | 'tipCon' | 'tipoNomina'
  | 'fAlta' | 'fTerm' | 'horario' | 'reemp' | 'horas' | 'tarj' | 'ctaBan' | 'documOk' | 'percepciones';

/**
 * Campos que se capturan según el tipo de movimiento (los que CAP-MOP.p habilita en cada caso):
 * A alta, B baja, P promoción, T transferencia, L licencia.
 */
const CAMPOS: Record<string, Campo[]> = {
  A: ['rfc', 'nombre', 'curp', 'ads', 'nivel', 'puesto', 'rango', 'tipCon', 'tipoNomina', 'fAlta', 'fTerm', 'horario', 'horas', 'tarj', 'ctaBan', 'documOk', 'percepciones'],
  B: ['rfc', 'curp', 'tipCon', 'fTerm', 'horario', 'horas', 'tarj', 'documOk'],
  P: ['rfc', 'curp', 'nivel', 'puesto', 'rango', 'tipCon', 'tipoNomina', 'fAlta', 'horario', 'reemp', 'horas', 'tarj', 'ctaBan', 'documOk', 'percepciones'],
  T: ['curp', 'ads'],
  L: ['curp', 'fAlta', 'fTerm'],
};

const hoy = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD

/**
 * Separa un nombre completo guardado como PATERNO MATERNO NOMBRES (formato de nómina).
 * Es una aproximación: apellidos compuestos (DE LA CRUZ) se pueden corregir en pantalla.
 */
function dividirNombre(completo: string): { nombres: string; primerApellido: string; segundoApellido: string } {
  const p = completo.trim().split(/\s+/).filter(Boolean);
  if (p.length <= 1) return { nombres: '', primerApellido: p[0] ?? '', segundoApellido: '' };
  if (p.length === 2) return { nombres: p[1], primerApellido: p[0], segundoApellido: '' };
  return { nombres: p.slice(2).join(' '), primerApellido: p[0], segundoApellido: p[1] };
}

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

@Component({
  selector: 'app-movimiento-formulario',
  standalone: true,
  imports: [RouterLink, FormsModule, DecimalPipe, SeleccionPersonal, PanelBajas, SelectBusqueda, Regresar],
  templateUrl: './movimiento-formulario.html',
  styleUrl: './movimiento-formulario.scss',
})
export class MovimientoFormulario {
  // Cabecera
  protected readonly folio = signal('');
  protected readonly fecMov = signal(hoy());
  /** Q1 — 1-15 Ene, Q2 — 16-fin Ene ... Q24 — 16-fin Dic. */
  protected readonly quincenas = MESES.flatMap((mes, i) => [
    { numero: i * 2 + 1, etiqueta: `Q${i * 2 + 1} — 1-15 ${mes}` },
    { numero: i * 2 + 2, etiqueta: `Q${i * 2 + 2} — 16-fin ${mes}` },
  ]);
  protected readonly noQna = signal<number | null>(null);
  protected readonly opcQuincenas: OpcionSel[] = this.quincenas.map((q) => ({ valor: q.numero, etiqueta: q.etiqueta }));
  protected readonly opcSiNo: OpcionSel[] = [{ valor: 'S', etiqueta: 'SÍ' }, { valor: 'N', etiqueta: 'NO' }];
  protected readonly opcSiNoNum: OpcionSel[] = [{ valor: 1, etiqueta: 'SÍ' }, { valor: 0, etiqueta: 'NO' }];
  // Nada viene preseleccionado: hasta elegir el tipo de movimiento solo se ve la primera sección.
  protected readonly tipoMov = signal('');
  protected readonly subtipoMov = signal('');

  // Empleado
  protected readonly curp = signal('');
  protected readonly nombres = signal('');
  protected readonly primerApellido = signal('');
  protected readonly segundoApellido = signal('');
  protected readonly rfc = signal('');
  protected readonly homoclave = signal('');
  protected readonly dependenciaId = signal<number | null>(null);
  protected readonly direccionId = signal<number | null>(null);
  protected readonly departamentoId = signal<number | null>(null);
  protected readonly nivel = signal<number | null>(null);
  protected readonly puestoClave = signal('');
  protected readonly rango = signal<number | null>(null);
  protected readonly tipCon = signal('');
  protected readonly tipoNomina = signal('');
  protected readonly fAlta = signal('');
  protected readonly fTerm = signal('');
  protected readonly horario = signal('');
  protected readonly hMat = signal('');
  protected readonly hVes = signal('');
  protected readonly tarj = signal<number | null>(null);
  protected readonly reemp = signal('');
  // Alta que sustituye una plaza: persona sustituida (nombre y puesto salen de saf.s_usuario).
  protected readonly sustituyePlaza = signal(false);
  protected readonly sustituido = signal<{ rfc: string; nombre: string; puesto: string } | null>(null);
  protected readonly ctaBan = signal('');
  protected readonly obs = signal('');
  protected readonly documOk = signal('');
  protected readonly percepciones = signal<Percepcion[]>([]);
  protected readonly percepcionesAnteriores = signal<number | null>(null);

  // Catálogos
  protected readonly tipos = signal<TipoMovimiento[]>([]);
  protected readonly fijos = signal<CatalogosFijos | null>(null);
  protected readonly dependencias = signal<OpcionCatalogo[]>([]);
  protected readonly direcciones = signal<OpcionCatalogo[]>([]);
  protected readonly departamentos = signal<OpcionCatalogo[]>([]);
  /** Catálogo completo de puestos activos (~900): el nombre se elige primero y el nivel después. */
  protected readonly puestos = signal<Puesto[]>([]);
  protected readonly puestoNombre = signal('');
  protected readonly nombresPuesto = computed(() =>
    [...new Set(this.puestos().map((p) => p.descripcion))].sort((a, b) => a.localeCompare(b, 'es')),
  );
  /** Rangos que se pueden capturar según el nivel (regla de CAP-MOP.p): 1-4 si el nivel es menor a 24, 1-5 en adelante. */
  protected readonly opcionesRango = computed(() => {
    const nivel = this.nivel();
    if (nivel == null) return [];
    return Array.from({ length: nivel < 24 ? 4 : 5 }, (_, i) => i + 1);
  });
  /** Niveles en que existe el puesto elegido; cada uno corresponde a una clave de puesto. */
  protected readonly opcionesNivel = computed(() => {
    const filas = this.puestos()
      .filter((p) => p.descripcion === this.puestoNombre())
      .sort((a, b) => a.nivel - b.nivel);
    return filas.map((p) => ({
      clave: p.clave,
      nivel: p.nivel,
      // Si dos claves comparten nivel (ej. SECRETARIO 31) se distingue con la clave.
      etiqueta: filas.filter((o) => o.nivel === p.nivel).length > 1 ? `${p.nivel} (${p.clave})` : `${p.nivel}`,
    }));
  });
  /**
   * Persona que viene de la consulta: si está activa en s_usuario no se le puede dar de alta;
   * si está inactiva (o solo en el histórico) únicamente se le puede dar de alta.
   */
  protected readonly estadoPersonaConsulta = signal<'activa' | 'inactiva' | null>(null);
  protected readonly opcTipos = computed<OpcionSel[]>(() => {
    const estado = this.estadoPersonaConsulta();
    return this.tipos()
      .filter((t) => (estado === 'activa' ? t.clave !== 'A' : estado === 'inactiva' ? t.clave === 'A' : true))
      .map((t) => ({ valor: t.clave, etiqueta: t.nombre }));
  });
  protected readonly opcSubtipos = computed<OpcionSel[]>(() => this.subtiposDelTipo().map((t) => ({ valor: t.clave, etiqueta: t.nombre })));
  protected readonly opcDependencias = computed<OpcionSel[]>(() => this.dependencias().map((d) => ({ valor: d.id, etiqueta: d.nombre })));
  protected readonly opcDirecciones = computed<OpcionSel[]>(() => this.direcciones().map((d) => ({ valor: d.id, etiqueta: d.nombre })));
  protected readonly opcDepartamentos = computed<OpcionSel[]>(() => this.departamentos().map((d) => ({ valor: d.id, etiqueta: d.nombre })));
  protected readonly opcNiveles = computed<OpcionSel[]>(() => this.opcionesNivel().map((o) => ({ valor: o.clave, etiqueta: o.etiqueta })));
  protected readonly opcRangos = computed<OpcionSel[]>(() => this.opcionesRango().map((r) => ({ valor: r, etiqueta: `${r}` })));
  protected readonly opcFormas = computed<OpcionSel[]>(() => (this.fijos()?.formasContratacion ?? []).map((f) => ({ valor: f.clave, etiqueta: f.nombre })));
  protected readonly opcNominas = computed<OpcionSel[]>(() => (this.fijos()?.tiposNomina ?? []).map((f) => ({ valor: f.clave, etiqueta: f.nombre })));
  protected readonly opcHorarios = computed<OpcionSel[]>(() => (this.fijos()?.horarios ?? []).map((f) => ({ valor: f.clave, etiqueta: f.nombre })));
  protected readonly catPercepciones = signal<CatPercepcion[]>([]);
  /** Percepciones que salen del tabulador para el nivel y rango elegidos: sueldo, gratificación y compensación (×2). */
  protected readonly opcionesTabulador = signal<Percepcion[]>([]);
  private consultaTabulador = 0;

  // Estado
  protected readonly modoEdicion = signal(false);
  protected readonly transmitido = signal(false);
  protected readonly cargandoInicial = signal(true);
  protected readonly enviando = signal(false);
  protected readonly intentoGuardar = signal(false);
  protected readonly resultadosBusqueda = signal<EmpleadoBusqueda[]>([]);
  protected readonly esAdmin;
  protected readonly puedeEditar;

  protected readonly subtiposDelTipo = computed(
    () => this.tipos().find((t) => t.clave === this.tipoMov())?.subtipos ?? [],
  );
  protected readonly totalPercepciones = computed(
    () => Math.round(this.percepciones().reduce((s, p) => s + (Number(p.importe) || 0), 0) * 100) / 100,
  );
  protected readonly esAlta = computed(() => this.tipoMov() === 'A');

  /**
   * Promoción, transferencia y licencia nuevas se eligen de la plantilla activa (saf.s_usuario):
   * nombre, CURP y RFC salen de ahí.
   */
  protected readonly eligeDePlantilla = computed(() => ['P', 'T', 'L'].includes(this.tipoMov()) && !this.modoEdicion());
  protected readonly accionPlantilla = computed(
    () => ({ P: 'promover', T: 'transferir', L: 'poner con licencia' } as Record<string, string>)[this.tipoMov()] ?? '',
  );
  protected readonly personaElegida = signal<PersonalBaja | null>(null);
  /** Nombre de la persona desde cuya consulta se abrió el movimiento. */
  private readonly nombreConsulta = signal('');
  /** A quién se le genera el movimiento (se muestra junto al título). */
  protected readonly nombrePersona = computed(
    () =>
      this.nombreConsulta() ||
      this.personaElegida()?.nombre ||
      [this.primerApellido(), this.segundoApellido(), this.nombres()].map((v) => v.trim()).filter(Boolean).join(' ').toUpperCase(),
  );
  /** Persona activa desde cuya consulta se abrió el movimiento nuevo. */
  protected readonly personaInicial = signal<PersonalBaja | null>(null);
  /** El formulario se abrió desde una persona activa: no se puede cambiar por otra. */
  protected readonly personaFija = computed(() => this.estadoPersonaConsulta() === 'activa');
  /** Persona inactiva: su CURP y RFC no se cambian (salvo que en sus datos vengan vacíos o incompletos). */
  protected readonly curpFija = computed(() => (this.personaInactiva()?.curp.trim().length ?? 0) === 18);
  protected readonly rfcFijo = computed(() => (this.personaInactiva()?.rfc?.trim().length ?? 0) >= 10);
  /** Persona inactiva o histórica desde cuya consulta se abrió el movimiento nuevo. */
  private readonly personaInactiva = signal<Persona | null>(null);

  // --- Baja de personal: se captura sobre la plantilla (saf.s_usuario) y se guarda en el concentrado temporal.
  /** Un movimiento nuevo de tipo BAJA no usa el formulario de empleado: elige personal y va al concentrado. */
  /** En promoción los datos del empleado son solo de consulta. */
  protected readonly esPromocion = computed(() => this.tipoMov() === 'P');
  protected readonly esLicencia = computed(() => this.tipoMov() === 'L');
  protected readonly esTransferencia = computed(() => this.tipoMov() === 'T');
  protected readonly esBaja = computed(() => this.tipoMov() === 'B' && !this.modoEdicion());
  protected readonly seleccionBaja = signal<number[]>([]);
  protected readonly obsBaja = signal('');
  protected readonly guardandoBajas = signal(false);
  protected readonly anioBaja = computed(() => Number(this.fecMov().slice(0, 4)) || new Date().getFullYear());
  private readonly selectorBajas = viewChild(SeleccionPersonal);
  private readonly panelBajas = viewChild(PanelBajas);
  protected readonly muestraAnteriores = computed(() => ['P', 'T'].includes(this.tipoMov()));

  private readonly busqueda$ = new Subject<string>();

  constructor(
    private readonly route: ActivatedRoute,
    private readonly router: Router,
    private readonly catalogos: CatalogosService,
    private readonly movimientos: MovimientosService,
    private readonly toast: ToastService,
    private readonly bajas: BajasService,
    authService: AuthService,
  ) {
    // Cada vez que cambia el puesto (nivel), el rango o la nómina, se recalculan los importes del tabulador.
    effect(() => {
      const puesto = this.puestoClave();
      const rango = this.rango();
      const tipo = this.tipoNomina();
      untracked(() => this.cargarOpcionesTabulador(puesto, rango, tipo));
    });

    const rol = authService.currentUser()?.rol ?? 'usuario';
    this.esAdmin = rol === 'administrador';
    this.puedeEditar = computed(() => ['administrador', 'capturista'].includes(rol) && !this.transmitido());

    this.busqueda$
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((q) => (q.trim().length >= 3 ? this.catalogos.buscarEmpleados(q).pipe(catchError(() => of([]))) : of([]))),
      )
      .subscribe((r) => this.resultadosBusqueda.set(r));

    this.cargarCatalogos();
  }

  /** ¿Este campo se captura para el tipo de movimiento elegido? */
  visible(campo: Campo): boolean {
    return CAMPOS[this.tipoMov()]?.includes(campo) ?? false;
  }

  // ------------------------------------------------------------------ carga

  private cargarCatalogos(): void {
    let pendientes = 5;
    const listo = () => {
      if (--pendientes === 0) this.iniciar();
    };
    this.catalogos.tiposMovimiento().subscribe({ next: (t) => { this.tipos.set(t); listo(); }, error: () => listo() });
    this.catalogos.fijos().subscribe({ next: (f) => { this.fijos.set(f); listo(); }, error: () => listo() });
    this.catalogos.dependencias().subscribe({ next: (d) => { this.dependencias.set(d); listo(); }, error: () => listo() });
    this.catalogos.percepciones('P').subscribe({ next: (p) => { this.catPercepciones.set(p); listo(); }, error: () => listo() });
    this.catalogos.puestos().subscribe({ next: (p) => { this.puestos.set(p); listo(); }, error: () => listo() });
  }

  private iniciar(): void {
    const folio = this.route.snapshot.paramMap.get('folio');
    if (folio) {
      this.modoEdicion.set(true);
      this.movimientos.obtener(folio).subscribe({
        next: (m) => {
          this.aplicar(m);
          this.cargandoInicial.set(false);
        },
        error: () => {
          this.toast.error('No se encontró el movimiento.');
          void this.router.navigate(['/movimientos']);
        },
      });
      return;
    }
    this.movimientos.siguienteFolio().subscribe({
      next: (r) => this.folio.set(r.folio),
      error: () => undefined,
    });
    const reingreso = Number(this.route.snapshot.queryParamMap.get('reingreso'));
    if (reingreso) this.prepararReingreso(reingreso);
    const activa = Number(this.route.snapshot.queryParamMap.get('persona'));
    if (activa) this.prepararPersonaActiva(activa);
    this.cargandoInicial.set(false);
  }

  /** Desde la consulta de una persona activa: queda marcada al elegir promoción, transferencia, licencia o baja. */
  private prepararPersonaActiva(id: number): void {
    this.movimientos.persona(id).subscribe({
      next: ({ persona }) => {
        if (!persona.activo) {
          // Está inactiva: no es una promoción/transferencia/baja, solo procede el alta.
          this.prepararReingreso(id);
          return;
        }
        this.estadoPersonaConsulta.set('activa');
        this.nombreConsulta.set(persona.nombre);
        this.bajas.personal(persona.rfc || persona.curp).subscribe({
          next: (lista) => {
            const p = lista.find((x) => x.id === id) ?? null;
            this.personaInicial.set(p);
            if (p) this.toast.success(`Elige el tipo de movimiento para ${p.nombre}.`);
            else this.toast.error('La persona no está disponible para un movimiento (revisa si ya tiene una baja registrada).');
          },
          error: () => this.toast.error('No se pudieron cargar los datos de la persona.'),
        });
      },
      error: () => this.toast.error('No se pudieron cargar los datos de la persona.'),
    });
  }

  /** Desde la consulta de una persona inactiva o histórica: se elige el tipo y, si es alta, se llenan sus datos. */
  private prepararReingreso(id: number): void {
    this.movimientos.persona(id).subscribe({
      next: ({ persona }) => {
        this.personaInactiva.set(persona);
        this.estadoPersonaConsulta.set('inactiva');
        this.nombreConsulta.set(persona.nombre);
        // Solo puede ser alta: se deja elegida para que se llenen sus datos.
        this.cambiarTipo('A');
        this.toast.success(`${persona.nombre} está inactiva: se captura un Alta (reingreso).`);
      },
      error: () => this.toast.error('No se pudieron cargar los datos de la persona.'),
    });
  }

  /** Alta de la persona inactiva: reingreso con sus datos de identidad. En otro tipo no se pueden usar. */
  private aplicarPersonaInactiva(tipo: string, anterior: string): void {
    const persona = this.personaInactiva();
    if (!persona) return;
    if (tipo === 'A') {
      this.subtipoMov.set('REI');
      this.cambiarCurp(persona.curp.trim().toUpperCase());
      this.asignarRfc(persona.rfc);
      this.nombres.set(persona.nombres);
      this.primerApellido.set(persona.primerApellido);
      this.segundoApellido.set(persona.segundoApellido);
      this.verificarIdentidad();
      return;
    }
    if (anterior === 'A') {
      this.cambiarCurp('');
      this.asignarRfc(null);
      this.nombres.set('');
      this.primerApellido.set('');
      this.segundoApellido.set('');
      this.avisosIdentidad.set([]);
    }
    if (tipo) this.toast.error(`${persona.nombre} está inactiva: solo se le puede capturar un Alta.`);
  }

  private aplicar(m: Movimiento): void {
    this.folio.set(m.folio);
    this.fecMov.set(m.fecMov);
    this.noQna.set(m.noQna);
    this.tipoMov.set(m.tipoMov);
    this.subtipoMov.set(m.subtipoMov);
    this.curp.set(m.curp);
    const n = m.nombres || m.primerApellido ? { nombres: m.nombres ?? '', primerApellido: m.primerApellido ?? '', segundoApellido: m.segundoApellido ?? '' } : dividirNombre(m.nombre);
    this.nombres.set(n.nombres);
    this.primerApellido.set(n.primerApellido);
    this.segundoApellido.set(n.segundoApellido);
    this.asignarRfc(m.rfc, m.homoclave);
    this.asignarAdscripcion(m.dependenciaId, m.direccionId, m.departamentoId);
    this.adscAnterior = m.tipoMov === 'T'
      ? { dependenciaId: m.dependenciaAntId ?? null, direccionId: m.direccionAntId ?? null, departamentoId: m.departamentoAntId ?? null }
      : null;
    this.adscActual.set({ dependencia: m.dependenciaAnt ?? '', direccion: m.direccionAnt ?? '', departamento: m.departamentoAnt ?? '' });
    this.seleccionarPuestoPorClave(m.puestoClave);
    this.rango.set(m.rango);
    this.tipCon.set(m.tipCon ?? '');
    this.tipoNomina.set(m.tipoNomina === 'D' ? 'P' : m.tipoNomina);
    this.fAlta.set(m.fAlta ?? '');
    this.fTerm.set(m.fTerm ?? '');
    this.horario.set(m.horario ?? '');
    this.hMat.set(m.hMat ?? '');
    this.hVes.set(m.hVes ?? '');
    this.tarj.set(m.tarj);
    this.reemp.set(m.reemp ?? '');
    this.sustituyePlaza.set(!!m.sustituyePlaza);
    this.sustituido.set(m.sustituyePlaza && m.sustituidoRfc ? { rfc: m.sustituidoRfc, nombre: m.sustituidoNombre ?? '', puesto: m.sustituidoPuesto ?? '' } : null);
    this.ctaBan.set(m.ctaBan ?? '');
    this.obs.set(m.obs ?? '');
    this.documOk.set(m.documOk === 'T' ? 'S' : m.documOk);
    this.percepciones.set(m.percepciones ?? []);
    this.percepcionesAnteriores.set(m.percepcionesAnteriores ?? null);
    this.transmitido.set(m.transmitido);
    this.cargarCatPercepciones(m.tipoNomina);
  }

  // --------------------------------------------------------------- cambios

  cambiarTipo(tipo: string): void {
    const inicial = this.personaInicial();
    const anterior = this.personaElegida();
    const tipoAnterior = this.tipoMov();
    this.tipoMov.set(tipo);
    this.seleccionBaja.set([]); // la lista de bajas se vuelve a crear vacía
    if (this.personaElegida()) this.elegirPersonal(null);
    // La persona que venía de la consulta se conserva al cambiar de tipo, salvo que se haya elegido otra.
    if (inicial && ['P', 'T', 'L'].includes(tipo) && (!anterior || anterior.id === inicial.id)) this.elegirPersonal(inicial);
    const subs = this.tipos().find((t) => t.clave === tipo)?.subtipos ?? [];
    // Transferencia tiene un solo subtipo (el select va bloqueado); en los demás el usuario elige.
    this.subtipoMov.set(tipo === 'T' ? (subs[0]?.clave ?? '') : '');
    this.aplicarPersonaInactiva(tipo, tipoAnterior);
  }

  /** Al elegir a la persona de la plantilla se llenan sus datos y su adscripción actual. */
  elegirPersonal(p: PersonalBaja | null): void {
    // La persona de la consulta llega dos veces (al cambiar el tipo y desde la lista): se cargan sus datos una sola.
    if (p && this.personaElegida()?.id === p.id) return;
    this.personaElegida.set(p);
    this.nombres.set(p?.nombres ?? '');
    this.primerApellido.set(p?.primerApellido ?? '');
    this.segundoApellido.set(p?.segundoApellido ?? '');
    this.curp.set(p?.curp ?? '');
    this.asignarRfc(p?.rfc ?? null);
    this.resultadosBusqueda.set([]);
    // En promoción y licencia la adscripción actual se conserva; en transferencia la nueva se elige desde cero.
    if (p && this.tipoMov() !== 'T') this.asignarAdscripcion(p.dependenciaId, p.direccionId, p.departamentoId);
    if (p && this.tipoMov() === 'P') this.rescatarPuesto(p.curp ?? '');
    this.adscAnterior = p ? { dependenciaId: p.dependenciaId, direccionId: p.direccionId, departamentoId: p.departamentoId } : null;
    this.cargarAdscripcionActual(p);
  }

  /** Promoción: trae el puesto, nivel, rango, forma de contratación y nómina actuales de la persona elegida. */
  private rescatarPuesto(curp: string): void {
    this.puestoNombre.set('');
    this.puestoClave.set('');
    this.nivel.set(null);
    this.rango.set(null);
    this.tipCon.set('');
    this.horario.set('');
    this.hMat.set('');
    this.hVes.set('');
    this.tarj.set(null);
    this.ctaBan.set('');
    this.percepciones.set([]);
    if (!curp) return;
    this.movimientos.datosPuesto(curp).subscribe({
      next: (d) => {
        if (d.puestoClave) this.seleccionarPuestoPorClave(d.puestoClave);
        else if (d.puesto) this.cambiarPuesto(d.puesto);
        if (d.rango != null) this.rango.set(d.rango);
        if (d.tipCon) this.tipCon.set(d.tipCon);
        if (d.horario) this.horario.set(d.horario);
        if (d.hMat) this.hMat.set(d.hMat);
        if (d.hVes) this.hVes.set(d.hVes);
        if (d.tarj != null) this.tarj.set(d.tarj);
        if (d.ctaBan) this.ctaBan.set(d.ctaBan);
        // Las percepciones registradas vuelven marcadas en la lista del tabulador y en la tabla.
        if (d.percepciones?.length) this.percepciones.set(d.percepciones.slice(0, 7).map((p) => ({ cve: p.cve, importe: p.importe })));
        if (d.tipoNomina) {
          this.tipoNomina.set(d.tipoNomina);
          this.cargarCatPercepciones(d.tipoNomina);
        }
        if (d.origen || d.horario || d.ctaBan) this.toast.success(`Datos actuales rescatados${d.origen ? ` (${d.origen})` : ''}.`);
        else this.toast.info('No hay datos actuales de puesto, horario ni banco; captúralos.');
      },
      error: () => undefined,
    });
  }

  /** Adscripción vigente de la persona elegida (solo lectura); no cambia si luego se edita la nueva adscripción. */
  /** Ids de la adscripción anterior (para exigir que en una transferencia la nueva sea distinta). */
  private adscAnterior: { dependenciaId: number | null; direccionId: number | null; departamentoId: number | null } | null = null;
  protected readonly adscActual = signal({ dependencia: '', direccion: '', departamento: '' });

  private cargarAdscripcionActual(p: PersonalBaja | null): void {
    const vacia = { dependencia: '', direccion: '', departamento: '' };
    this.adscActual.set(vacia);
    if (!p) return;
    const dependencia = this.dependencias().find((d) => d.id === p.dependenciaId)?.nombre ?? '';
    this.adscActual.set({ ...vacia, dependencia });
    if (p.dependenciaId != null) {
      this.catalogos.direcciones(p.dependenciaId).subscribe((ds) => {
        const direccion = ds.find((d) => d.id === p.direccionId)?.nombre ?? '';
        if (this.personaElegida() === p) this.adscActual.update((a) => ({ ...a, direccion }));
      });
    }
    if (p.direccionId != null) {
      this.catalogos.departamentos(p.direccionId).subscribe((ds) => {
        const departamento = ds.find((d) => d.id === p.departamentoId)?.nombre ?? '';
        if (this.personaElegida() === p) this.adscActual.update((a) => ({ ...a, departamento }));
      });
    }
  }

  /** Marca o desmarca "sustituye alguna plaza"; al desmarcar se olvida la persona elegida. */
  alternarSustitucion(marcado: boolean): void {
    this.sustituyePlaza.set(marcado);
    if (!marcado) this.sustituido.set(null);
  }

  elegirSustituido(p: PersonalBaja | null): void {
    this.sustituido.set(p ? { rfc: p.rfc, nombre: p.nombre, puesto: p.puesto ?? '' } : null);
  }

  /** Actualiza una parte del nombre y lanza la búsqueda en nómina con lo que se escribe. */
  escribirNombre(campo: 'nombres' | 'primerApellido' | 'segundoApellido', texto: string): void {
    this[campo].set(texto);
    // Con persona de la plantilla solo se corrige su nombre: no se busca a nadie más.
    if (!this.eligeDePlantilla()) this.busqueda$.next(texto);
  }

  /** El RFC base son 10 caracteres; si llega completo (13) se separa la homoclave. */
  private asignarRfc(rfc: string | null, homoclave?: string | null): void {
    const completo = (rfc ?? '').trim();
    this.rfc.set(completo.slice(0, 10));
    this.homoclave.set(homoclave ?? (completo.length > 10 ? completo.slice(10) : ''));
  }

  /** Dependencia → Dirección → Departamento: cada lista depende de la selección anterior. */
  cambiarDependencia(id: number | null): void {
    this.dependenciaId.set(id);
    this.direccionId.set(null);
    this.departamentoId.set(null);
    this.direcciones.set([]);
    this.departamentos.set([]);
    if (id != null) this.catalogos.direcciones(id).subscribe((d) => this.direcciones.set(d));
  }

  cambiarDireccion(id: number | null): void {
    this.direccionId.set(id);
    this.departamentoId.set(null);
    this.departamentos.set([]);
    if (id != null) this.catalogos.departamentos(id).subscribe((d) => this.departamentos.set(d));
  }

  /** Fija los tres valores y carga las listas que dependen de ellos (al abrir un movimiento o pre-llenar). */
  private asignarAdscripcion(dependencia: number | null, direccion: number | null, departamento: number | null): void {
    this.dependenciaId.set(dependencia);
    this.direccionId.set(direccion);
    this.departamentoId.set(departamento);
    this.direcciones.set([]);
    this.departamentos.set([]);
    if (dependencia != null) this.catalogos.direcciones(dependencia).subscribe((d) => this.direcciones.set(d));
    if (direccion != null) this.catalogos.departamentos(direccion).subscribe((d) => this.departamentos.set(d));
  }

  private nombreVacio(): boolean {
    return !this.nombres().trim() && !this.primerApellido().trim() && !this.segundoApellido().trim();
  }

  /** Equivale al trigger de CURP en CAP-MOP: trae del empleado todo lo que falta capturar. */
  elegirEmpleado(e: EmpleadoBusqueda): void {
    this.resultadosBusqueda.set([]);
    this.curp.set(e.curp);
    this.cargarPrellenado(e.curp);
  }

  /** Error de estructura o dígito verificador de la CURP capturada en una alta (null si es válida o aún no se captura). */
  protected readonly errorCurp = computed(() => {
    const curp = this.curp().trim();
    return this.esAlta() && curp.length > 0 ? errorDeCurp(curp) : null;
  });

  /** Sexo, fecha y entidad de nacimiento de la alta, tomados de la CURP; en una nueva se muestran al validar. */
  protected readonly nacimiento = computed(() => {
    const d = this.modoEdicion() || this.renapo() ? datosDeCurp(this.curp()) : null;
    if (!d) return { sexo: '', fecha: '', entidad: '' };
    const sexo = { H: 'HOMBRE', M: 'MUJER', X: 'NO BINARIO' }[d.sexo] ?? d.sexo;
    return { sexo, fecha: d.fechaNacimiento.split('-').reverse().join('/'), entidad: d.entidadNacimiento };
  });

  /** Respuesta de RENAPO y la CURP a la que corresponde: si se edita la CURP, deja de mostrarse. */
  private readonly consultaRenapo = signal<{ curp: string; r: ResultadoRenapo } | null>(null);
  protected readonly consultandoRenapo = signal(false);
  protected readonly renapo = computed(() => {
    const c = this.consultaRenapo();
    return c && c.curp === this.curp().trim().toUpperCase() ? c.r : null;
  });

  /**
   * En una alta nueva el nombre se toma de la CURP (RENAPO): los campos se habilitan cuando ya se llenó,
   * o si el servicio no está disponible, para no impedir la captura.
   */
  protected readonly nombreBloqueado = computed(() => {
    if (!this.esAlta() || this.modoEdicion()) return false;
    const estado = this.renapo()?.estado;
    return estado !== 'encontrada' && estado !== 'no_disponible';
  });

  /** El nombre que viene de RENAPO es el oficial: no se puede escribir encima. */
  protected readonly nombreDeRenapo = computed(() => this.esAlta() && this.renapo()?.estado === 'encontrada');

  /** Si cambia la CURP después de consultarla, el nombre traído de RENAPO ya no corresponde. */
  cambiarCurp(valor: string): void {
    this.curp.set(valor);
    const consulta = this.consultaRenapo();
    if (consulta && consulta.curp !== valor.trim().toUpperCase()) {
      if (consulta.r.estado === 'encontrada' && !this.modoEdicion()) {
        this.nombres.set('');
        this.primerApellido.set('');
        this.segundoApellido.set('');
      }
      this.consultaRenapo.set(null);
    }
  }

  /** El botón se habilita con la CURP bien formada y el RFC completo (10 + homoclave). */
  protected readonly puedeValidar = computed(() => this.curp().trim().length === 18 && !this.errorCurp() && this.rfcCompleto().length === 13);

  /** Un solo botón: consulta la CURP en RENAPO (llena los datos) y el RFC en el SAT. */
  validarDatos(): void {
    if (!this.puedeValidar()) return;
    this.verificarEnRenapo();
    this.verificarEnSat();
  }

  verificarEnRenapo(): void {
    const curp = this.curp().trim().toUpperCase();
    if (!curp || this.errorCurp() || this.consultandoRenapo()) return;
    this.consultandoRenapo.set(true);
    this.movimientos.verificarRenapo(curp).subscribe({
      next: (r) => {
        this.consultaRenapo.set({ curp, r });
        this.consultandoRenapo.set(false);
        // Si existe, el nombre oficial se llena solo (no hace nada si mientras tanto se cambió la CURP).
        this.usarDatosRenapo();
      },
      error: (err: HttpErrorResponse) => {
        this.consultandoRenapo.set(false);
        const mensaje = err.error?.message ?? 'No se pudo consultar RENAPO.';
        this.consultaRenapo.set({ curp, r: { estado: 'no_disponible', mensaje } });
        this.toast.error(mensaje);
      },
    });
  }

  private usarDatosRenapo(): void {
    const d = this.renapo()?.datos;
    if (!d) return;
    this.nombres.set(d.nombres);
    this.primerApellido.set(d.primerApellido);
    this.segundoApellido.set(d.segundoApellido);
  }

  /** Respuesta del SAT y el RFC completo al que corresponde: si se edita, deja de mostrarse. */
  private readonly consultaSat = signal<{ rfc: string; r: ResultadoRfc } | null>(null);
  protected readonly consultandoSat = signal(false);
  protected readonly rfcCompleto = computed(() => `${this.rfc().trim()}${this.homoclave().trim()}`.toUpperCase());
  protected readonly sat = computed(() => {
    const c = this.consultaSat();
    return c && c.rfc === this.rfcCompleto() ? c.r : null;
  });

  verificarEnSat(): void {
    const rfc = this.rfcCompleto();
    if (rfc.length !== 13 || this.consultandoSat()) return;
    this.consultandoSat.set(true);
    this.movimientos.verificarRfcSat(rfc, this.curp().trim().toUpperCase()).subscribe({
      next: (r) => {
        this.consultaSat.set({ rfc, r });
        this.consultandoSat.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.consultandoSat.set(false);
        this.toast.error(err.error?.message ?? 'No se pudo consultar el SAT.');
      },
    });
  }

  /** Avisos del RFC y la CURP de una alta (no coinciden o ya existen en saf). */
  protected readonly avisosIdentidad = signal<string[]>([]);

  /** Se consulta al salir del RFC o de la CURP, para avisar antes de guardar. */
  verificarIdentidad(): void {
    const rfc = this.rfc().trim().toUpperCase();
    const curp = this.curp().trim().toUpperCase();
    if (!this.esAlta() || rfc.length < 10 || curp.length < 18) {
      this.avisosIdentidad.set([]);
      return;
    }
    this.movimientos
      .verificarIdentidad(rfc, curp, this.subtipoMov() || 'NUE', this.modoEdicion() ? this.folio() : undefined)
      .subscribe({ next: (r) => this.avisosIdentidad.set(r.problemas), error: () => undefined });
  }

  alSalirDeCurp(): void {
    this.verificarIdentidad();
    const curp = this.curp().trim();
    if (!this.esAlta() && curp.length >= 10 && this.nombreVacio()) this.cargarPrellenado(curp);
  }

  private cargarPrellenado(curp: string): void {
    this.catalogos.prellenado(curp).subscribe({
      next: (p) => {
        this.curp.set(p.curp);
        const n = dividirNombre(p.nombre);
        this.nombres.set(n.nombres);
        this.primerApellido.set(n.primerApellido);
        this.segundoApellido.set(n.segundoApellido);
        this.asignarRfc(p.rfc);
        if (this.dependenciaId() == null) {
          this.asignarAdscripcion(p.dependenciaId, p.direccionId, p.departamentoId);
        }
        if (!this.puestoClave() && p.puestoClave) this.seleccionarPuestoPorClave(p.puestoClave);
        if (this.rango() == null) this.rango.set(p.rango);
        if (p.tipoNomina) this.tipoNomina.set(p.tipoNomina);
        if (!this.fAlta()) this.fAlta.set(p.fAlta ?? '');
        if (!this.ctaBan()) this.ctaBan.set(p.ctaBan ?? '');
        if (p.horario) {
          this.hMat.set(p.horario.hMat ?? '');
          this.hVes.set(p.horario.hVes ?? '');
          this.tarj.set(p.horario.tarj);
        }
        if (!this.percepciones().length) this.percepciones.set(p.percepciones);
        this.percepcionesAnteriores.set(p.percepcionesAnteriores);
        this.cargarCatPercepciones(this.tipoNomina());
        this.toast.success('Datos del empleado cargados desde nómina.');
      },
      error: (err: HttpErrorResponse) =>
        this.toast.error(err.error?.message ?? 'Esta CURP no pertenece a ningún empleado.'),
    });
  }

  /** Primero se elige el puesto; el nivel se elige después entre los que existen para ese puesto. */
  cambiarPuesto(nombre: string): void {
    this.puestoNombre.set(nombre);
    this.puestoClave.set('');
    this.nivel.set(null);
    this.rango.set(null);
    const opciones = this.opcionesNivel();
    if (opciones.length === 1) this.cambiarNivel(opciones[0].clave);
  }

  /** El nivel elegido determina la clave del puesto (sus dos últimos dígitos son el nivel). */
  cambiarNivel(clave: string): void {
    const puesto = this.puestos().find((p) => p.clave === clave);
    this.puestoClave.set(puesto?.clave ?? '');
    this.nivel.set(puesto?.nivel ?? null);
    this.ajustarRango();
  }

  /** Si el rango ya capturado no existe para el nuevo nivel, se limpia. */
  private ajustarRango(): void {
    const rango = this.rango();
    if (rango != null && !this.opcionesRango().includes(rango)) this.rango.set(null);
  }

  private seleccionarPuestoPorClave(clave: string | null | undefined): void {
    const puesto = this.puestos().find((p) => p.clave === clave);
    this.puestoNombre.set(puesto?.descripcion ?? '');
    this.puestoClave.set(puesto?.clave ?? clave ?? '');
    this.nivel.set(puesto?.nivel ?? null);
  }

  /** Al cambiar de nómina, la clave de sueldo cambia: 01 (central) <-> 05 (honorarios). */
  cambiarNomina(tipo: string): void {
    const anterior = this.tipoNomina();
    this.tipoNomina.set(tipo);
    this.cargarCatPercepciones(tipo);
    const deCve = tipo === 'H' ? 1 : 5;
    const aCve = tipo === 'H' ? 5 : 1;
    if (anterior && anterior !== tipo) {
      this.percepciones.update((ps) => ps.map((p) => (p.cve === deCve ? { ...p, cve: aCve, descripcion: undefined } : p)));
    }
  }

  private cargarCatPercepciones(tipoNomina: string): void {
    this.catalogos.percepciones(tipoNomina).subscribe((c) => this.catPercepciones.set(c));
  }

  /** Claves que se ofrecen al capturar: solo percepciones (las deducciones también están en el catálogo). */
  protected readonly clavesCapturables = computed(() => this.catPercepciones().filter((c) => c.naturaleza === 'P'));
  protected readonly opcClaves = computed<OpcionSel[]>(() =>
    this.clavesCapturables().map((c) => ({ valor: c.cve, etiqueta: `${c.cve} · ${c.descCorta || c.descripcion}` })),
  );

  partidaDe(cve: number): string {
    const partida = this.catPercepciones().find((c) => c.cve === cve)?.partida;
    return partida && partida !== '0' ? partida : '';
  }

  descripcionDe(cve: number): string {
    return this.catPercepciones().find((c) => c.cve === cve)?.descripcion ?? '';
  }

  // ----------------------------------------------------------- percepciones

  agregarPercepcion(): void {
    if (this.percepciones().length >= 7) {
      this.toast.error('Un movimiento admite máximo 7 percepciones.');
      return;
    }
    this.percepciones.update((ps) => [...ps, { cve: 0, importe: 0 }]);
  }

  cambiarPercepcion(i: number, cambios: Partial<Percepcion>): void {
    // Como en CAP-MOP: al elegir una clave del tabulador (sueldo, gratificación, compensación) el importe se llena solo.
    const deTabulador = cambios.cve ? this.opcionesTabulador().find((o) => o.cve === cambios.cve) : undefined;
    const final = deTabulador ? { ...cambios, importe: deTabulador.importe } : cambios;
    this.percepciones.update((ps) => ps.map((p, idx) => (idx === i ? { ...p, ...final } : p)));
  }

  private cargarOpcionesTabulador(puesto: string, rango: number | null, tipoNomina: string): void {
    const consulta = ++this.consultaTabulador;
    if (!puesto || !rango || !tipoNomina) {
      this.opcionesTabulador.set([]);
      return;
    }
    this.catalogos.sugeridasAlta(puesto, rango, tipoNomina).subscribe({
      next: (lineas) => {
        if (consulta !== this.consultaTabulador) return;
        this.opcionesTabulador.set(lineas);
        this.completarAltaConTabulador(lineas);
      },
      error: () => {
        if (consulta === this.consultaTabulador) this.opcionesTabulador.set([]);
      },
    });
  }

  /**
   * Como en CAP-MOP: en una alta nueva, con el puesto, el nivel y el rango ya capturados, se cargan solas
   * las percepciones del tabulador (sueldo, gratificación y compensación). Si ya hay percepciones, solo se
   * recalculan las del tabulador; las demás no se tocan. Al editar un movimiento guardado no se cambia nada.
   */
  private completarAltaConTabulador(lineas: Percepcion[]): void {
    if (!this.esAlta() || this.modoEdicion() || !lineas.length) return;
    if (!this.percepciones().length) {
      this.percepciones.set(lineas.map((l) => ({ cve: l.cve, importe: l.importe })));
      return;
    }
    const importes = new Map(lineas.map((l) => [l.cve, l.importe]));
    this.percepciones.update((ps) => ps.map((p) => (importes.has(p.cve) ? { ...p, importe: importes.get(p.cve)! } : p)));
  }

  /** Qué falta para poder calcular las percepciones del tabulador. */
  protected readonly faltaParaTabulador = computed(() => {
    if (!this.puestoClave() || !this.rango()) return 'Elige el puesto, el nivel y el rango para ver las percepciones del tabulador.';
    if (!this.tipoNomina()) return 'Elige el tipo de nómina para calcular las percepciones del tabulador.';
    return '';
  });

  protected conceptoTabulador(cve: number): string {
    const nombres: Record<number, string> = { 1: 'SUELDO', 5: 'SUELDOS Y SALARIOS COMPACTADOS', 11: 'COMPENSACIÓN', 12: 'GRATIFICACIÓN' };
    return this.descripcionDe(cve) || nombres[cve] || `Clave ${cve}`;
  }

  protected estaAgregada(cve: number): boolean {
    return this.percepciones().some((p) => p.cve === cve);
  }

  /** Marca o desmarca una percepción del tabulador: la agrega con su importe o la quita. */
  alternarTabulador(opcion: Percepcion, marcada: boolean): void {
    if (!marcada) {
      this.percepciones.update((ps) => ps.filter((p) => p.cve !== opcion.cve));
      return;
    }
    if (this.estaAgregada(opcion.cve)) return;
    if (this.percepciones().length >= 7) {
      this.toast.error('Un movimiento admite máximo 7 percepciones.');
      return;
    }
    this.percepciones.update((ps) => [...ps, { cve: opcion.cve, importe: opcion.importe }]);
  }

  quitarPercepcion(i: number): void {
    this.percepciones.update((ps) => ps.filter((_, idx) => idx !== i));
  }

  /**
   * Recalcula con el tabulador (nivel y rango actuales) SOLO las percepciones del tabulador que ya están
   * en la tabla: sueldo (1/5), gratificación (12) y compensación (11). No agrega ninguna nueva (eso se hace
   * con las casillas) y deja intactas las demás percepciones.
   */
  sugerirPercepciones(): void {
    if (!this.puestoClave() || !this.rango()) {
      this.toast.error('Elige primero el puesto, el nivel y el rango.');
      return;
    }
    const importes = new Map(this.opcionesTabulador().map((o) => [o.cve, o.importe]));
    if (!this.percepciones().some((p) => importes.has(p.cve))) {
      this.toast.error('Marca primero las percepciones del tabulador que quieres calcular.');
      return;
    }
    this.percepciones.update((ps) =>
      ps.map((p) => (importes.has(p.cve) ? { ...p, importe: importes.get(p.cve)! } : p)),
    );
    this.toast.success('Importes recalculados con el tabulador.');
  }

  // ---------------------------------------------------------------- guardar

  private armar(): GuardarMovimiento {
    const opc = (v: string) => (v.trim() ? v.trim() : undefined);
    return {
      folio: this.modoEdicion() ? undefined : opc(this.folio()),
      fecMov: this.fecMov(),
      noQna: this.noQna() ?? 0,
      tipoMov: this.tipoMov(),
      subtipoMov: this.subtipoMov(),
      curp: this.curp().trim().toUpperCase(),
      rfc: opc(this.rfc()),
      homoclave: opc(this.homoclave()),
      nombres: this.nombres().trim(),
      primerApellido: this.primerApellido().trim(),
      segundoApellido: opc(this.segundoApellido()),
      dependenciaId: this.dependenciaId() ?? 0,
      direccionId: this.direccionId() ?? undefined,
      departamentoId: this.departamentoId() ?? undefined,
      puestoClave: this.puestoClave(),
      rango: this.rango() ?? 0,
      tipCon: opc(this.tipCon()),
      // Bajas y licencias no capturan la nómina: se manda central por omisión.
      tipoNomina: this.tipoNomina() || 'P',
      fAlta: opc(this.fAlta()),
      fTerm: opc(this.fTerm()),
      reemp: this.esAlta() ? undefined : opc(this.reemp()),
      sustituyePlaza: this.esAlta() ? this.sustituyePlaza() : undefined,
      sustituidoRfc: this.esAlta() && this.sustituyePlaza() ? this.sustituido()?.rfc : undefined,
      horario: opc(this.horario()),
      hMat: opc(this.hMat()),
      hVes: opc(this.hVes()),
      tarj: this.tarj() ?? undefined,
      ctaBan: opc(this.ctaBan()),
      obs: opc(this.obs()),
      // La licencia y la transferencia no capturan documentación: se consideran completas para poder validarlas.
      documOk: this.esLicencia() || this.esTransferencia() ? 'S' : this.documOk() || 'N',
      percepciones: this.percepciones().filter((p) => p.cve > 0).map((p) => ({ cve: p.cve, importe: Number(p.importe) || 0 })),
    };
  }

  /** Validaciones de pantalla (las mismas que bloqueaban "salvar" en CAP-MOP); el servidor vuelve a validar. */
  private faltantes(): string[] {
    const f: string[] = [];
    if (!this.tipoMov()) f.push('Selecciona el tipo de movimiento');
    if (this.eligeDePlantilla() && !this.personaElegida()) f.push('Selecciona a la persona de la plantilla');
    if (this.tipoMov() && !this.subtipoMov()) f.push('Selecciona el subtipo');
    if (!this.noQna() || this.noQna()! < 1 || this.noQna()! > 24) f.push('La quincena debe estar entre 1 y 24');
    if (!this.curp().trim()) f.push('La CURP no puede ir en blanco');
    else if (this.errorCurp()) f.push(this.errorCurp()!);
    if (!this.nombres().trim()) f.push('El nombre(s) no puede ir en blanco');
    if (!this.primerApellido().trim()) f.push('El primer apellido no puede ir en blanco');
    if (this.visible('ads') && !this.dependenciaId()) f.push('La dependencia no puede ir en blanco');
    if (this.tipoMov() === 'T' && this.dependenciaId() && this.adscAnterior
      && this.adscAnterior.dependenciaId === this.dependenciaId()
      && (this.adscAnterior.direccionId ?? null) === (this.direccionId() ?? null)
      && (this.adscAnterior.departamentoId ?? null) === (this.departamentoId() ?? null)) {
      f.push('La nueva adscripción debe ser distinta a la anterior');
    }
    if (this.visible('puesto') && !this.puestoClave()) f.push('El puesto no puede ir en blanco');
    if (this.visible('rango') && !this.rango()) f.push('El rango no puede ir en blanco');
    if (this.esAlta() && !this.tipCon()) f.push('El tipo de contrato no puede ir en blanco');
    // El RFC (10 caracteres) es el usuario con el que se registra a la persona en saf al enviar la alta a nómina.
    if (this.esAlta() && this.rfc().trim().length < 10) f.push('El RFC (10 caracteres) es obligatorio en una alta');
    if (this.esAlta() && this.rfc().trim().length >= 10 && this.curp().trim().toUpperCase().slice(0, 10) !== this.rfc().trim().toUpperCase()) {
      f.push('El RFC debe coincidir con los primeros 10 caracteres de la CURP');
    }
    if (this.visible('tipoNomina') && !this.tipoNomina()) f.push('Selecciona el tipo de nómina');
    if (this.esAlta() && this.sustituyePlaza() && !this.sustituido()) f.push('Selecciona a la persona a la que sustituye');
    if (this.tipoMov() === 'B' && !this.fTerm()) f.push('La fecha de término es obligatoria en una baja');
    if (this.esLicencia()) {
      if (!this.fAlta()) f.push('La fecha de inicio de la licencia es obligatoria');
      if (!this.fTerm()) f.push('La fecha de fin de la licencia es obligatoria');
      if (this.fAlta() && this.fTerm() && this.fTerm() < this.fAlta()) f.push('La fecha de fin no puede ser anterior a la de inicio');
    }
    return f;
  }

  /** Guarda las bajas elegidas en el concentrado temporal de la quincena (sin crear folio de movimiento). */
  guardarBajas(): void {
    if (!this.noQna()) return this.toast.error('Elige la quincena.');
    if (!this.fecMov()) return this.toast.error('Captura la fecha de la baja.');
    if (!this.subtipoMov()) return this.toast.error('Elige el subtipo (motivo) de la baja.');
    if (!this.seleccionBaja().length) return this.toast.error('Selecciona al menos una persona.');

    this.guardandoBajas.set(true);
    this.bajas.crear({
      anio: this.anioBaja(),
      noQna: this.noQna()!,
      fechaBaja: this.fecMov(),
      subtipo: this.subtipoMov(),
      observaciones: this.obsBaja().trim() || undefined,
      personal: this.seleccionBaja(),
    }).subscribe({
      next: ({ creadas }) => {
        this.guardandoBajas.set(false);
        this.toast.success(`${creadas} baja(s) guardada(s) en el concentrado de la quincena.`);
        window.location.assign('/movimientos');
      },
      error: (err: HttpErrorResponse) => {
        this.guardandoBajas.set(false);
        this.toast.error(err.error?.message ?? 'No se pudieron guardar las bajas.');
      },
    });
  }

  /** Deja el formulario como recién abierto: recarga la pantalla de captura. */
  limpiar(): void {
    window.location.assign('/movimientos/nuevo');
  }

  guardar(): void {
    this.intentoGuardar.set(true);
    const faltantes = this.faltantes();
    if (faltantes.length) {
      this.toast.error(faltantes[0]);
      return;
    }
    this.enviando.set(true);
    const datos = this.armar();
    const peticion = this.modoEdicion()
      ? this.movimientos.actualizar(this.folio(), datos)
      : this.movimientos.crear(datos);
    peticion.subscribe({
      next: (m) => {
        this.enviando.set(false);
        this.toast.success('Registro salvado.');
        // Recarga completa de la página y regresa a la lista de movimientos.
        window.location.assign('/movimientos');
      },
      error: (err: HttpErrorResponse) => {
        this.enviando.set(false);
        const msg = err.error?.message;
        this.toast.error(Array.isArray(msg) ? msg.join(' · ') : (msg ?? 'No se pudo guardar el movimiento.'));
      },
    });
  }

  eliminar(): void {
    Swal.fire({
      title: '¿Eliminar este movimiento?',
      text: `Se eliminará el folio ${this.folio()}.`,
      icon: 'warning',
      showCancelButton: true,
      reverseButtons: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: 'var(--brand-danger)',
    }).then((r) => {
      if (!r.isConfirmed) return;
      this.movimientos.eliminar(this.folio()).subscribe({
        next: () => {
          this.toast.success('Movimiento eliminado.');
          void this.router.navigate(['/movimientos']);
        },
        error: (err: HttpErrorResponse) => this.toast.error(err.error?.message ?? 'No se pudo eliminar.'),
      });
    });
  }

  invalido(valor: unknown): boolean {
    return this.intentoGuardar() && (valor === null || valor === undefined || valor === '' || valor === 0);
  }
}
