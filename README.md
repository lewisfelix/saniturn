# Saniturn v1.0 — primera versión de prueba

## Publicación en GitHub Pages
1. Crea un repositorio nuevo (por ejemplo `mis-turnos`) en GitHub. Para Pages gratuito normalmente será público. No subas hojas de turnos, calendarios personales ni capturas con datos reales.
2. Descomprime el ZIP y sube los archivos de esta carpeta a la raíz del repositorio (index.html, app.js, style.css, sw.js, manifest.json, iconos y este README).
3. En Settings > Pages, selecciona Deploy from a branch, rama main y / (root). Guarda. GitHub mostrará la URL cuando termine el despliegue.
4. Abre esa URL en Safari. En Compartir, selecciona Añadir a pantalla de inicio. Espera a que aparezca «Recursos offline preparados». Comprueba que abre en modo avión.

## Uso
Selecciona un DOCX, escribe o selecciona el nombre exacto (se ignoran tildes y mayúsculas), revisa las fechas y turnos, filtra el periodo y exporta el ICS. El nombre se recuerda localmente tras seleccionarlo. Para un DOC antiguo, abre Word o LibreOffice y guarda como DOCX localmente. No uses conversores en línea.

## Horarios y límites
Los horarios de María se han configurado según las indicaciones recibidas. Consulta tarde se interpreta como Hospital. R prevalece sobre la fila; P no modifica el horario. La noche termina al día siguiente a las 09:00 si es sábado, domingo o festivo configurado. La lista inicial de festivos de Madrid capital no se ha contrastado oficialmente: cubre 2026 y algunos días de enero de 2027; revísala y amplíala en Configuración. Las horas son nominales de reloj, no ajustadas al cambio de hora de verano/invierno. El ICS sí convierte a UTC desde Europe/Madrid. Los turnos sin horario conocido se marcan para revisión y solo se exportan como día completo previa confirmación. Otros profesionales pueden tener turnos especiales sin reglas definidas. No se garantiza interpretación de formatos de Word distintos de los ejemplos. Comprueba siempre el periodo detectado, especialmente si empieza en el mes anterior o tiene semanas omitidas. Los identificadores son estables, pero el calendario receptor puede duplicar importaciones. No se fusionan documentos ni se guarda un histórico.

## Privacidad
No hay backend, dependencias externas, analítica ni carga de documentos. El lector usa las APIs nativas del navegador y mantiene los datos en memoria; localStorage conserva nombre y configuración. La política CSP bloquea conexiones de la página. GitHub puede registrar accesos al sitio. El calendario exportado puede sincronizarse con el proveedor de calendario elegido. El service worker almacena los recursos estáticos, no las hojas. Al actualizar la app, cambia CACHE en sw.js para renovar los recursos. Se necesita un navegador moderno con DecompressionStream('deflate-raw').

## Pruebas
Se ejecutó el lector y el generador ICS en Chromium mediante una página de prueba con los dos documentos reales (el DOC convertido localmente a DOCX): septiembre 23 eventos, 174 h; diciembre-enero 20 eventos, 157 h. Se revisó el listado contra las hojas. La navegación a localhost y file:// estaba bloqueada en el entorno de pruebas; no se ha verificado el despliegue real, service worker, CSP en producción ni Safari/iOS. Antes de usar en producción, probar modo avión, importación ICS, festivos y ausencia de peticiones externas. Ningún documento real ni nombre de trabajador está incluido en el paquete.

### v1.3
Desglose plegable por horas o turnos, con gráfico circular y detalle por servicio. Las horas desconocidas se indican aparte.
