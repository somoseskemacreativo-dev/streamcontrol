# StreamControl — PWA de control de suscripciones

Aplicación local, sin dependencias, para un administrador. Interfaz en español, adaptable a móvil y escritorio.

## Publicar en GitHub Pages
1. Crea un repositorio **nuevo** (por ejemplo `streamcontrol`), sin mezclarlo con otros proyectos.
2. Descomprime el ZIP y sube todos los archivos de esta carpeta a la raíz del repositorio. No subas respaldos ni datos de clientes al repositorio.
3. En GitHub, abre Settings → Pages → Build and deployment → Deploy from a branch. Selecciona `main` y `/ (root)` y guarda.
4. Abre la URL HTTPS que GitHub Pages muestre. Crea una contraseña maestra fuerte y única. Si tu navegador lo permite, instala la PWA desde el botón Instalar o desde el menú del navegador.
5. Registra una venta de prueba antes de introducir datos reales. Exporta un respaldo desde Ajustes.

También puedes probarla en localhost con `python -m http.server 8000` desde la carpeta y abrir `http://localhost:8000`. No abrir directamente index.html desde el explorador: el servicio trabajador y algunas funciones de seguridad requieren un contexto seguro.

## Reglas de negocio
- Vencimiento del cliente = fecha de entrega + plazo vendido + compensaciones. El plazo se expresa en días o meses calendario. Si se omite, se aplican los 30 días originales. La fecha es local, sin contar el día de entrega como día 1.
- Alerta anticipada configurable: 3 días por defecto. El día del vencimiento se muestra como «Vence hoy». Días 1 a 3 después: «Vencida». Desde el día 4 el ciclo aparece en Historial. El estado se calcula al consultar, sin escribir en la bóveda. Los registros archivados explícitamente conservan su fecha.
- Renovar crea un nuevo ciclo y conserva el anterior. Si se renueva antes del vencimiento, la fecha sugerida es la fecha de vencimiento previa; puede editarse. El ciclo anterior se archiva al renovar.
- Los clientes se agrupan por WhatsApp internacional normalizado. Las estadísticas contabilizan ciclos y no ingresos, porque no se ha solicitado precio de venta.
- WhatsApp abre un mensaje editable: no lo envía automáticamente ni incluye contraseñas.

## Seguridad, almacenamiento y límites
- La bóveda se cifra localmente mediante AES-GCM de 256 bits; clave derivada por PBKDF2-SHA256 con 600.000 iteraciones y sal aleatoria. La contraseña maestra no se almacena. No existe recuperación de contraseña.
- Los datos viven en localStorage del navegador, no en el repositorio, ni en un servidor. No hay sincronización entre dispositivos o perfiles del navegador. Usa una sola ventana para editar. La app verifica el contenido antes de guardar y usa Web Locks si el navegador lo permite. Si otra ventana ya guardó cambios, vuelve a desbloquear y repite tu edición. Cierra las versiones anteriores antes de actualizar.
- El botón Bloquear vuelve a ocultar los datos. Bloquea la app al terminar de usarla; los datos están accesibles mientras permanece desbloqueada. El portapapeles queda bajo control del sistema operativo.
- Exporta regularmente un respaldo cifrado desde Ajustes. Borrar datos del sitio puede eliminar la bóveda. Importar un respaldo reemplaza la bóveda actual; la aplicación verifica la contraseña del respaldo antes de reemplazarlo.
- El service worker guarda los archivos de la interfaz para uso sin conexión después de la primera carga. Los avisos son visuales dentro de la PWA; no hay notificaciones push cuando está cerrada. No se ha integrado Supabase ni autenticación remota.
- Código inicial sin auditoría de seguridad independiente. Utiliza solamente accesos que estés autorizado a administrar y revisa las condiciones comerciales de las plataformas.

## Cliente y proveedor

- En **Nueva venta** o **Editar**, define la duración vendida. Abre **Proveedor y compra** para registrar nombre, WhatsApp internacional o enlace web, inicio y duración de la compra. Los datos son opcionales. Si solo indicas la duración, la compra empieza en la fecha de entrega.
- Usa **+ Proveedor** para añadir la compra a una venta activa sin editar los datos del cliente. El número de cada contacto abre su chat. **Avisar al cliente** conserva el mensaje editable sobre el vencimiento de su servicio.
- En **Control**, el aviso de proveedores aparece siete días antes de que termine cada compra. **Revisar** filtra las compras próximas y vencidas en orden de vencimiento. El aviso sigue activo hasta renovar o archivar la venta. No se envían mensajes ni notificaciones con la aplicación cerrada.
- **Renovar proveedor** propone empezar en el vencimiento anterior o en la fecha actual si ya pasó. Guarda la compra anterior en **Ver datos**. Se mantienen los datos, la duración y las compensaciones del cliente. **Renovar cliente** crea un nuevo ciclo comercial y conserva las fechas de compra introducidas salvo cambios expresos.
- Por ejemplo, una venta de Spotify por 12 meses y una compra por 3 meses iniciadas el 27 de diciembre de 2026 vencen el 27 de diciembre de 2027 y el 27 de marzo de 2027, respectivamente. El primer aviso de compra aparece el 20 de marzo de 2027.
- Un mes calendario termina el mismo día del mes de destino o el último día si ese número no existe. Para plazos fijos de 30 días selecciona **Días**.

## Compatibilidad y pruebas

El formato cifrado v1, la clave local y la contraseña maestra se mantienen. Los campos nuevos de cada venta son opcionales. La actualización no ejecuta migraciones ni escribe registros al abrir la bóveda. Exporta un respaldo cifrado antes de actualizar. Evita utilizar versiones antiguas para editar ventas con plazos personalizados porque calculan todos los ciclos como 30 días.

Ejecuta `node --test tests/streamcontrol.cjs` con Node.js 22 o posterior. Las pruebas utilizan datos ficticios y Web Crypto con interfaz y almacenamiento simulados. Para comprobar la instalación y el modo sin conexión, usa un perfil de prueba independiente.
