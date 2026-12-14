# StreamControl — PWA de control de suscripciones

Versión inicial local, sin dependencias, para un administrador. Interfaz en español, adaptable a móvil y escritorio.

## Publicar en GitHub Pages
1. Crea un repositorio **nuevo** (por ejemplo `streamcontrol`), sin mezclarlo con otros proyectos.
2. Descomprime el ZIP y sube todos los archivos de esta carpeta a la raíz del repositorio. No subas respaldos ni datos de clientes al repositorio.
3. En GitHub, abre Settings → Pages → Build and deployment → Deploy from a branch. Selecciona `main` y `/ (root)` y guarda.
4. Abre la URL HTTPS que GitHub Pages muestre. Crea una contraseña maestra fuerte y única. Si tu navegador lo permite, instala la PWA desde el botón Instalar o desde el menú del navegador.
5. Registra una venta de prueba antes de introducir datos reales. Exporta un respaldo desde Ajustes.

También puedes probarla en localhost con `python -m http.server 8000` desde la carpeta y abrir `http://localhost:8000`. No abrir directamente index.html desde el explorador: el servicio trabajador y algunas funciones de seguridad requieren un contexto seguro.

## Reglas de negocio
- Vencimiento = fecha de entrega + 30 días calendario + compensaciones. La fecha es local, sin contar el día de entrega como día 1.
- Alerta anticipada configurable: 3 días por defecto. El día del vencimiento se muestra como «Vence hoy». Días 1 a 3 después: «Vencida». Desde el día 4: historial, automáticamente al abrir/desbloquear o mientras la app esté abierta.
- Renovar crea un nuevo ciclo y conserva el anterior. Si se renueva antes del vencimiento, la fecha sugerida es la fecha de vencimiento previa; puede editarse. El ciclo anterior se archiva al renovar.
- Los clientes se agrupan por WhatsApp internacional normalizado. Las estadísticas contabilizan ciclos y no ingresos, porque no se ha solicitado precio de venta.
- WhatsApp abre un mensaje editable: no lo envía automáticamente ni incluye contraseñas.

## Seguridad, almacenamiento y límites
- La bóveda se cifra localmente mediante AES-GCM de 256 bits; clave derivada por PBKDF2-SHA256 con 600.000 iteraciones y sal aleatoria. La contraseña maestra no se almacena. No existe recuperación de contraseña.
- Los datos viven en localStorage del navegador, no en el repositorio, ni en un servidor. No hay sincronización entre dispositivos o perfiles del navegador. No usar varias pestañas para editar al mismo tiempo.
- El botón Bloquear vuelve a ocultar los datos. Bloquea la app al terminar de usarla; los datos están accesibles mientras permanece desbloqueada. El portapapeles queda bajo control del sistema operativo.
- Exporta regularmente un respaldo cifrado desde Ajustes. Borrar datos del sitio puede eliminar la bóveda. Importar un respaldo reemplaza la bóveda actual; la aplicación verifica la contraseña del respaldo antes de reemplazarlo.
- El service worker guarda los archivos de la interfaz para uso sin conexión después de la primera carga. Los avisos son visuales dentro de la PWA; no hay notificaciones push cuando está cerrada. No se ha integrado Supabase ni autenticación remota.
- Código inicial sin auditoría de seguridad independiente. Utiliza solamente accesos que estés autorizado a administrar y revisa las condiciones comerciales de las plataformas.

## Verificación realizada
Sintaxis JavaScript verificada con Node y pruebas de lógica de fechas, alertas, archivo, compensaciones y cifrado de almacenamiento. Las pruebas de interacción completa en Chromium no pudieron ejecutarse por una restricción de navegación del entorno; la instalación, el modo offline y el flujo visual deben validarse en tu navegador antes de operar con datos reales.
