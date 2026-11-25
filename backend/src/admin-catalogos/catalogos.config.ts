export type TipoCampo = 'texto' | 'numero' | 'decimal' | 'bool' | 'select';

export interface Campo {
  nombre: string;
  etiqueta: string;
  tipo: TipoCampo;
  requerido?: boolean;
  /** Longitud máxima (texto). */
  max?: number;
  /** Opciones fijas (select). */
  opciones?: { valor: string | number; etiqueta: string }[];
  /** Opciones tomadas de otra tabla (select). */
  ref?: { tabla: string; valor: string; etiqueta: string };
  /** Solo se captura al crear (llaves): al editar queda de solo lectura. */
  soloAlta?: boolean;
  /** No aparece como columna de la tabla (sí en el formulario). */
  ocultarEnTabla?: boolean;
  ayuda?: string;
}

export interface Dependencia {
  tabla: string;
  columna: string;
  /** Texto para el aviso cuando impide el borrado. */
  nombre: string;
}

export interface ConfigCatalogo {
  clave: string;
  titulo: string;
  descripcion: string;
  tabla: string;
  /** Columnas de la llave primaria (1 o más). */
  pk: string[];
  campos: Campo[];
  busqueda: string[];
  orden: string;
  /** Columnas por las que se puede filtrar con selects (deben ser campos select). */
  filtros?: string[];
  /** Con columna de estado (activo) no se borra: se desactiva. Sin ella se elimina el renglón. */
  borradoLogico: boolean;
  /** Base de datos donde vive la tabla: la propia o la externa (saf). */
  conexion?: 'externa';
  /** Nombre de la columna activo/inactivo (por omisión `activo`). */
  columnaActivo?: string;
  /** Columnas de fecha de creación y modificación (por omisión created_at / updated_at). */
  marcas?: { creado: string; modificado: string };
  /** Valores fijos que se agregan al crear (ej. la columna Creado de saf). */
  extrasAlta?: Record<string, unknown>;
  /** Columnas que repiten el valor de otra (ej. C_presupDir = c_presup en saf). */
  copiar?: Record<string, string>;
  dependencias?: Dependencia[];
  /** Historial de cambios: tabla y cómo llenar sus columnas. */
  bitacora?: BitacoraConfig;
}

export interface BitacoraConfig {
  tabla: string;
  /** Columnas de la bitácora que identifican el renglón (se llenan con los datos del registro). */
  llave: (registro: Record<string, unknown>) => Record<string, unknown>;
  /** Columna de la bitácora para el campo cambiado; algunas bitácoras guardan el rango aparte. */
  campo?: (campo: string) => Record<string, unknown>;
  /** Longitud en que se recortan los valores (80 en texto; las de tabulador son decimales). */
  decimales?: boolean;
}

const SI_NO = [{ valor: 1, etiqueta: 'Sí' }, { valor: 0, etiqueta: 'No' }];
const NOMINAS = [
  { valor: 'P', etiqueta: 'P · Central' },
  { valor: 'H', etiqueta: 'H · Honorarios' },
  { valor: 'D', etiqueta: 'D · Heredada' },
];

const rangos = (prefijo: string, etiqueta: string): Campo[] =>
  [1, 2, 3, 4, 5].map((r) => ({
    nombre: `${prefijo}_${r}`,
    etiqueta: `${etiqueta} ${r}`,
    tipo: 'decimal' as const,
    ocultarEnTabla: true,
  }));

export const CATALOGOS: ConfigCatalogo[] = [
  {
    clave: 'puestos',
    titulo: 'Puestos',
    descripcion: 'Catálogo de puestos. Los dos últimos dígitos de la clave son el nivel.',
    tabla: 'cat_puestos',
    pk: ['id'],
    campos: [
      { nombre: 'clave', etiqueta: 'Clave', tipo: 'texto', requerido: true, max: 10 },
      { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', requerido: true, max: 80 },
      { nombre: 'nivel', etiqueta: 'Nivel', tipo: 'numero', requerido: true, ayuda: 'Normalmente son los dos últimos dígitos de la clave.' },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'bool' },
    ],
    busqueda: ['clave', 'descripcion'],
    orden: 'descripcion, nivel',
    borradoLogico: true,
    bitacora: { tabla: 'cat_puestos_bitacora', llave: (r) => ({ clave: r['clave'] }) },
  },
  {
    clave: 'percepciones',
    titulo: 'Percepciones y deducciones',
    descripcion: 'Claves de percepciones y deducciones por tipo de nómina.',
    tabla: 'cat_percepciones',
    pk: ['id'],
    campos: [
      { nombre: 'cve', etiqueta: 'Clave', tipo: 'numero', requerido: true },
      { nombre: 'tipo_nomina', etiqueta: 'Tipo de nómina', tipo: 'select', requerido: true, opciones: NOMINAS },
      { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', requerido: true, max: 60 },
      { nombre: 'desc_corta', etiqueta: 'Descripción corta', tipo: 'texto', max: 15 },
      { nombre: 'naturaleza', etiqueta: 'Naturaleza', tipo: 'select', requerido: true, opciones: [{ valor: 'P', etiqueta: 'P · Percepción' }, { valor: 'D', etiqueta: 'D · Deducción' }] },
      { nombre: 'fija_eventual', etiqueta: 'Fija / eventual', tipo: 'select', opciones: [{ valor: 'F', etiqueta: 'F · Fija' }, { valor: 'E', etiqueta: 'E · Eventual' }] },
      { nombre: 'partida', etiqueta: 'Partida presupuestal', tipo: 'texto', max: 15 },
      { nombre: 'cve_iss', etiqueta: 'Clave ISSEMYM', tipo: 'numero', ocultarEnTabla: true },
      { nombre: 'g_issemym', etiqueta: '% grava ISSEMYM', tipo: 'decimal', ocultarEnTabla: true },
      { nombre: 'g_med', etiqueta: '% grava servicio médico', tipo: 'decimal', ocultarEnTabla: true },
      { nombre: 'grava_ispt', etiqueta: 'Grava ISPT', tipo: 'bool', ocultarEnTabla: true },
      { nombre: 'ded_issemym', etiqueta: 'Deducción ISSEMYM', tipo: 'bool', ocultarEnTabla: true },
      { nombre: 'des_pro', etiqueta: 'Desglose en promoción', tipo: 'bool', ocultarEnTabla: true },
      { nombre: 'activo', etiqueta: 'Activa', tipo: 'bool' },
    ],
    busqueda: ['cve', 'descripcion', 'desc_corta', 'partida'],
    orden: 'cve, tipo_nomina',
    filtros: ['tipo_nomina', 'naturaleza'],
    borradoLogico: true,
    bitacora: { tabla: 'cat_percepciones_bitacora', llave: (r) => ({ cve: r['cve'], tipo_nomina: r['tipo_nomina'] }) },
  },
  {
    clave: 'tipos-movimiento',
    titulo: 'Tipos de movimiento',
    descripcion: 'Alta, baja, licencia, promoción y transferencia.',
    tabla: 'cat_tipos_movimiento',
    pk: ['id'],
    campos: [
      { nombre: 'clave', etiqueta: 'Clave', tipo: 'texto', requerido: true, max: 1, ayuda: 'Una letra; es la que usan los movimientos (A, B, L, P, T).' },
      { nombre: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, max: 30 },
    ],
    busqueda: ['clave', 'nombre'],
    orden: 'id',
    borradoLogico: false,
    dependencias: [
      { tabla: 'cat_subtipos_movimiento', columna: 'tipo_movimiento_id', nombre: 'subtipos' },
    ],
  },
  {
    clave: 'subtipos-movimiento',
    titulo: 'Subtipos de movimiento',
    descripcion: 'Motivos de cada tipo de movimiento (nuevo ingreso, renuncia, etc.).',
    tabla: 'cat_subtipos_movimiento',
    pk: ['id'],
    campos: [
      { nombre: 'tipo_movimiento_id', etiqueta: 'Tipo de movimiento', tipo: 'select', requerido: true, ref: { tabla: 'cat_tipos_movimiento', valor: 'id', etiqueta: 'nombre' } },
      { nombre: 'clave', etiqueta: 'Clave', tipo: 'texto', requerido: true, max: 3 },
      { nombre: 'nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, max: 40 },
      { nombre: 'activo', etiqueta: 'Activo', tipo: 'bool' },
    ],
    busqueda: ['clave', 'nombre'],
    orden: 'tipo_movimiento_id, clave',
    filtros: ['tipo_movimiento_id'],
    borradoLogico: true,
  },
  {
    clave: 'dependencias',
    titulo: 'Dependencias',
    descripcion: 'Catálogo de dependencias (base saf: t_dependencia).',
    tabla: 't_dependencia',
    pk: ['id_Dependencia'],
    conexion: 'externa' as const,
    columnaActivo: 'Estado',
    marcas: { creado: 'F_Creacion', modificado: 'U_Modificacion' },
    extrasAlta: { Creado: 1 },
    campos: [
      { nombre: 'C_presupDep', etiqueta: 'Clave presupuestal', tipo: 'numero', requerido: true },
      { nombre: 'Nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, max: 100 },
      { nombre: 'nombre_completo', etiqueta: 'Nombre completo', tipo: 'texto', max: 250 },
      { nombre: 'orden', etiqueta: 'Orden', tipo: 'numero' },
      { nombre: 'Estado', etiqueta: 'Activa', tipo: 'bool' },
    ],
    busqueda: ['Nombre', 'nombre_completo', 'C_presupDep'],
    orden: 'orden, Nombre',
    filtros: ['Estado'],
    borradoLogico: true,
  },
  {
    clave: 'direcciones',
    titulo: 'Direcciones',
    descripcion: 'Catálogo de direcciones (base saf: t_direccion).',
    tabla: 't_direccion',
    pk: ['id_Direccion'],
    conexion: 'externa' as const,
    columnaActivo: 'Estado',
    marcas: { creado: 'F_Creacion', modificado: 'U_Modificacion' },
    extrasAlta: { Creado: 1 },
    campos: [
      { nombre: 'id_Dependencia', etiqueta: 'Dependencia', tipo: 'select', requerido: true, ref: { tabla: 't_dependencia', valor: 'id_Dependencia', etiqueta: 'Nombre' } },
      { nombre: 'c_presup', etiqueta: 'Clave presupuestal', tipo: 'numero', requerido: true },
      { nombre: 'Nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, max: 100 },
      { nombre: 'nombre_completo', etiqueta: 'Nombre completo', tipo: 'texto', max: 250 },
      { nombre: 'Estado', etiqueta: 'Activa', tipo: 'bool' },
    ],
    busqueda: ['Nombre', 'nombre_completo', 'c_presup'],
    orden: 'id_Dependencia, Nombre',
    filtros: ['id_Dependencia', 'Estado'],
    borradoLogico: true,
    copiar: { C_presupDir: 'c_presup' },
  },
  {
    clave: 'departamentos',
    titulo: 'Departamentos',
    descripcion: 'Catálogo de departamentos (base saf: t_departamento).',
    tabla: 't_departamento',
    pk: ['id_Departamento'],
    conexion: 'externa' as const,
    columnaActivo: 'Estado',
    marcas: { creado: 'F_Creacion', modificado: 'U_Modificacion' },
    extrasAlta: { Creado: 1 },
    campos: [
      { nombre: 'id_Dependencia', etiqueta: 'Dependencia', tipo: 'select', requerido: true, ref: { tabla: 't_dependencia', valor: 'id_Dependencia', etiqueta: 'Nombre' } },
      { nombre: 'id_Direccion', etiqueta: 'Dirección', tipo: 'select', requerido: true, ref: { tabla: 't_direccion', valor: 'id_Direccion', etiqueta: 'nombre_completo' } },
      { nombre: 'c_presup', etiqueta: 'Clave presupuestal', tipo: 'numero', requerido: true },
      { nombre: 'Nombre', etiqueta: 'Nombre', tipo: 'texto', requerido: true, max: 100 },
      { nombre: 'nombre_completo', etiqueta: 'Nombre completo', tipo: 'texto', max: 500 },
      { nombre: 'Estado', etiqueta: 'Activo', tipo: 'bool' },
    ],
    busqueda: ['Nombre', 'nombre_completo', 'c_presup'],
    orden: 'id_Dependencia, id_Direccion, c_presup',
    filtros: ['id_Dependencia', 'id_Direccion', 'Estado'],
    borradoLogico: true,
    copiar: { C_presupDepto: 'c_presup' },
  },
  {
    clave: 'tabulador-versiones',
    titulo: 'Versiones del tabulador',
    descripcion: 'Cada versión agrupa los importes por nivel y rango. Solo una puede estar vigente.',
    tabla: 'tabulador_versiones',
    pk: ['id'],
    campos: [
      { nombre: 'clave', etiqueta: 'Clave', tipo: 'texto', requerido: true, max: 20, ayuda: 'Por ejemplo Q0226.' },
      { nombre: 'anio', etiqueta: 'Año', tipo: 'numero', requerido: true },
      { nombre: 'quincena_inicio', etiqueta: 'Quincena de inicio', tipo: 'numero', requerido: true },
      { nombre: 'estatus', etiqueta: 'Estatus', tipo: 'select', requerido: true, opciones: [{ valor: 'borrador', etiqueta: 'Borrador' }, { valor: 'vigente', etiqueta: 'Vigente' }, { valor: 'historica', etiqueta: 'Histórica' }] },
      { nombre: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', max: 200 },
    ],
    busqueda: ['clave', 'descripcion'],
    orden: 'anio desc, quincena_inicio desc',
    filtros: ['estatus'],
    borradoLogico: false,
    dependencias: [{ tabla: 'tabla_rang', columna: 'version_id', nombre: 'niveles del tabulador' }],
  },
  {
    clave: 'tabulador',
    titulo: 'Tabulador (niveles y rangos)',
    descripcion: 'Importe de cada nivel, de sus rangos 1 a 5 y de la compensación por rango.',
    tabla: 'tabla_rang',
    pk: ['version_id', 'nivel'],
    campos: [
      { nombre: 'version_id', etiqueta: 'Versión', tipo: 'select', requerido: true, soloAlta: true, ref: { tabla: 'tabulador_versiones', valor: 'id', etiqueta: 'clave' } },
      { nombre: 'nivel', etiqueta: 'Nivel', tipo: 'numero', requerido: true, soloAlta: true },
      { nombre: 'imp_nivel', etiqueta: 'Importe del nivel', tipo: 'decimal' },
      ...rangos('imp_ran', 'Importe rango'),
      ...rangos('imp_comp', 'Compensación rango'),
    ],
    busqueda: ['nivel'],
    orden: 'version_id desc, nivel',
    filtros: ['version_id'],
    borradoLogico: false,
    bitacora: {
      tabla: 'tabulador_bitacora',
      decimales: true,
      llave: (r) => ({ version_id: r['version_id'], nivel: r['nivel'] }),
      campo: (c) => {
        const m = /_(\d)$/.exec(c);
        return { campo: c.replace(/_\d$/, ''), rango: m ? Number(m[1]) : null };
      },
    },
  },
];

export const SI_NO_OPCIONES = SI_NO;
