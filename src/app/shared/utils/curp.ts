const ESTADOS = new Set([
  'AS', 'BC', 'BS', 'CC', 'CL', 'CM', 'CS', 'CH', 'DF', 'DG', 'GT', 'GR', 'HG', 'JC', 'MC', 'MN', 'MS',
  'NT', 'NL', 'OC', 'PL', 'QT', 'QR', 'SP', 'SL', 'SR', 'TC', 'TS', 'TL', 'VZ', 'YN', 'ZS', 'NE',
]);
const DICCIONARIO = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
const FORMA = /^[A-Z][AEIOUX][A-Z]{2}(\d{2})(\d{2})(\d{2})([HMX])([A-Z]{2})[B-DF-HJ-NP-TV-Z]{3}([A-Z\d])(\d)$/;

/**
 * Valida una CURP sin conexión: estructura, fecha de nacimiento real, sexo, entidad y dígito verificador.
 * No comprueba que exista en RENAPO. Devuelve el motivo del error, o null si es válida.
 */
export function errorDeCurp(valor: string): string | null {
  const curp = (valor ?? '').trim().toUpperCase();
  if (curp.length !== 18) return 'La CURP debe tener 18 caracteres';
  const m = FORMA.exec(curp);
  if (!m) return 'La CURP no tiene un formato válido (4 letras, fecha AAMMDD, sexo, entidad, 3 consonantes, homoclave y dígito)';
  const [, aa, mm, dd, , entidad, homoclave] = m;
  // La homoclave es un número para nacidos hasta 1999 y una letra desde 2000.
  const anio = (/\d/.test(homoclave) ? 1900 : 2000) + Number(aa);
  const fecha = new Date(Date.UTC(anio, Number(mm) - 1, Number(dd)));
  if (fecha.getUTCFullYear() !== anio || fecha.getUTCMonth() !== Number(mm) - 1 || fecha.getUTCDate() !== Number(dd)) {
    return 'La fecha de nacimiento de la CURP no es válida';
  }
  if (!ESTADOS.has(entidad)) return `La entidad "${entidad}" de la CURP no es válida`;
  const suma = [...curp.slice(0, 17)].reduce((s, c, i) => s + DICCIONARIO.indexOf(c) * (18 - i), 0);
  if ((10 - (suma % 10)) % 10 !== Number(curp[17])) return 'El dígito verificador de la CURP no es correcto; revisa que esté bien capturada';
  return null;
}

const NOMBRES_ENTIDAD: Record<string, string> = {
  AS: 'AGUASCALIENTES', BC: 'BAJA CALIFORNIA', BS: 'BAJA CALIFORNIA SUR', CC: 'CAMPECHE', CL: 'COAHUILA', CM: 'COLIMA',
  CS: 'CHIAPAS', CH: 'CHIHUAHUA', DF: 'CIUDAD DE MÉXICO', DG: 'DURANGO', GT: 'GUANAJUATO', GR: 'GUERRERO', HG: 'HIDALGO',
  JC: 'JALISCO', MC: 'ESTADO DE MÉXICO', MN: 'MICHOACÁN', MS: 'MORELOS', NT: 'NAYARIT', NL: 'NUEVO LEÓN', OC: 'OAXACA',
  PL: 'PUEBLA', QT: 'QUERÉTARO', QR: 'QUINTANA ROO', SP: 'SAN LUIS POTOSÍ', SL: 'SINALOA', SR: 'SONORA', TC: 'TABASCO',
  TS: 'TAMAULIPAS', TL: 'TLAXCALA', VZ: 'VERACRUZ', YN: 'YUCATÁN', ZS: 'ZACATECAS', NE: 'NACIDO EN EL EXTRANJERO',
};

/** Sexo, fecha (AAAA-MM-DD) y entidad de nacimiento que van codificados en una CURP válida; null si no lo es. */
export function datosDeCurp(valor: string): { sexo: string; fechaNacimiento: string; entidadNacimiento: string } | null {
  if (errorDeCurp(valor)) return null;
  const curp = valor.trim().toUpperCase();
  const siglo = /\d/.test(curp[16]) ? '19' : '20';
  return {
    sexo: curp[10],
    fechaNacimiento: `${siglo}${curp.slice(4, 6)}-${curp.slice(6, 8)}-${curp.slice(8, 10)}`,
    entidadNacimiento: NOMBRES_ENTIDAD[curp.slice(11, 13)],
  };
}
