import type { SUsuario } from '../database/models/s-usuario.model';

const PARTICULAS = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'SAN', 'SANTA', 'VAN', 'VON', 'MC']);

/**
 * s_usuario guarda el nombre completo en Nombre como "PATERNO MATERNO NOMBRES". Si trae los apellidos en
 * A_Paterno / A_Materno se usan; si no, se separa por posición (apellidos compuestos se corrigen en pantalla).
 */
export function partesNombre(u: SUsuario) {
  const completo = (u.Nombre ?? '').trim().replace(/\s+/g, ' ');
  const paterno = (u.A_Paterno && u.A_Paterno !== 'NULL' ? u.A_Paterno : '').trim();
  const materno = (u.A_Materno && u.A_Materno !== 'NULL' ? u.A_Materno : '').trim();
  if (paterno) {
    const apellidos = [paterno, materno].filter(Boolean).join(' ');
    const nombres = completo.startsWith(apellidos) ? completo.slice(apellidos.length).trim() : completo;
    return { nombres, primerApellido: paterno, segundoApellido: materno };
  }
  // Las partículas (DE, LA, DEL…) van unidas a la palabra siguiente: "DE LA CRUZ" es un solo apellido.
  const p: string[] = [];
  let pendiente = '';
  for (const palabra of completo.split(' ').filter(Boolean)) {
    if (PARTICULAS.has(palabra.toUpperCase())) pendiente += `${palabra} `;
    else {
      p.push(pendiente + palabra);
      pendiente = '';
    }
  }
  if (pendiente) p.push(pendiente.trim());
  if (p.length <= 1) return { nombres: '', primerApellido: p[0] ?? '', segundoApellido: '' };
  if (p.length === 2) return { nombres: p[1], primerApellido: p[0], segundoApellido: '' };
  return { nombres: p.slice(2).join(' '), primerApellido: p[0], segundoApellido: p[1] };
}
