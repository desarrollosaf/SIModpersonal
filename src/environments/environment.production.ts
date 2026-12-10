export const environment = {
  production: true,
  // Pide cambiar la contraseña en el primer ingreso (users_safs.cambio_contrasena = 0). Desactivado por ahora.
  forzarCambioContrasena: false,
  // Relativa: el navegador la resuelve con el base-href (/personal/ -> /personal/api).
  apiUrl: 'api',
};
