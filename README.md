# Saniturn 2.0.0

[Abrir Saniturn](https://lewisfelix.github.io/saniturn/)

Saniturn es una aplicación web personal para consultar y organizar turnos sanitarios. Es una herramienta no oficial, sin afiliación a Sanitas. Comprueba las fechas y los horarios con la planificación de tu centro.

## Instalación

Abre la dirección HTTPS de Saniturn en un navegador actualizado. Para usarla como aplicación instalada, instala primero y configura tu agenda desde el icono. El navegador y la aplicación instalada pueden utilizar almacenamientos separados.

- **iPhone o iPad**. En Safari, pulsa Compartir, elige «Añadir a pantalla de inicio», activa «Abrir como app web» si aparece y confirma.
- **Windows y otros ordenadores**. En Chrome o Edge, usa la opción de instalación de la barra de direcciones o del menú del navegador. En versiones compatibles de Safari para Mac, utiliza «Añadir al Dock». También puedes utilizar la web sin instalarla.

Espera a que Ajustes indique «Recursos disponibles sin conexión». Abre de nuevo la aplicación sin red para comprobarlo. Para consultar tus turnos después de cerrar, activa también el guardado local. La caché sin conexión conserva los recursos de la aplicación.

## Primera hoja y perfil

1. Importa una hoja de Word en formato DOCX con mes y año en el título o nombre de archivo, tablas semanales, una columna de servicio y siete columnas de lunes a domingo con los números de día. Otros diseños pueden no interpretarse correctamente. Para un archivo DOC antiguo, guarda una copia DOCX en Word o LibreOffice en tu dispositivo.
2. Busca tu nombre, elige si quieres recordar tus turnos en ese dispositivo y confirma. Si el guardado está desactivado, las asignaciones y cambios solo duran durante la sesión.
3. Revisa la cobertura, las advertencias y los horarios. Una fecha sin cobertura no equivale a un día libre. Las semanas con fechas que no se pueden confirmar se excluyen. Los nombres que coinciden tras normalizar mayúsculas y tildes pueden resultar indistinguibles.

Puedes consultar temporalmente a otros profesionales en modo de solo lectura mientras la hoja esté abierta. Para volver a consultarlos tras cerrar, importa la hoja de nuevo. Solo hay una planificación activa. Si confirmas su sustitución, se descartan sus cambios personales. No se conserva histórico.

## Agenda, horarios y estadísticas

Selecciona un día para añadir, editar o eliminar turnos y añadir notas. Puedes restaurar un original modificado o eliminado. La restauración descarta la edición y la nota. Las altas manuales eliminadas no se recuperan. Revisa los avisos de solapamiento y duplicados. Si hay variantes para una misma asignación, se utiliza provisionalmente la última.

Los horarios se interpretan en Europe/Madrid. Un fin anterior al inicio corresponde al día siguiente. La noche CIP-HOSPIT termina a las 09:00 si el día de fin es sábado, domingo o festivo configurado y a las 08:30 en los demás casos. La marca R prevalece sobre la fila y P mantiene el horario habitual. Revisa las mañanas de Costa Rica y los refuerzos especiales. Los horarios desconocidos quedan pendientes de confirmación.

La lista inicial incluye los festivos de Madrid capital de 2026 y 2027. Revisa los horarios y completa los festivos de otros periodos en Ajustes. Las estadísticas suman horas nominales programadas sin compensar cambios de hora y excluyen de la suma los turnos sin horario.

### Festivos de Madrid capital en 2027

El [calendario laboral de la Comunidad de Madrid](https://www.comunidad.madrid/empleo/calendario-laboral-comunidad-madrid-municipios) recoge las doce fiestas nacionales y autonómicas del Decreto 82/2026, de 30 de septiembre. Son el 1 y 6 de enero, 19, 25 y 26 de marzo, 1 de mayo, 16 de agosto (traslado de la Asunción), 12 de octubre, 1 de noviembre y 6, 8 y 25 de diciembre.

El [Ayuntamiento de Madrid](https://diario.madrid.es/blog/2026/10/10/calendario-laboral-2027-todos-los-dias-festivos-en-la-ciudad-de-madrid/) añade el 15 de mayo (San Isidro) y el 9 de noviembre (Almudena). San Isidro se mantiene en sábado.

La versión 2.0 utiliza almacenamiento propio. Si usabas la versión anterior o la candidata, importa tu hoja y revisa los horarios y festivos personalizados en Ajustes. Los cambios de la candidata no se transfieren automáticamente.

## Exportación de calendario

En Agenda pulsa «Exportar», selecciona el periodo y comprueba el profesional, el resumen y los avisos. El archivo ICS incluye la agenda activa en ese momento, con altas y cambios, sin eliminaciones ni notas personales. Los turnos pendientes pueden exportarse como eventos de día completo previa confirmación. Importa el archivo en tu calendario y comprueba el resultado.

No hay sincronización. Una nueva importación puede duplicar eventos. Saniturn no actualiza ni borra entradas anteriores de calendarios externos. El nombre del archivo y su contenido pueden identificar al profesional. Tu proveedor de calendario podría sincronizarlos.

## Privacidad y almacenamiento

El DOCX se procesa en el dispositivo. Saniturn no envía la hoja ni los turnos a un servidor y no utiliza cuentas, analítica ni dependencias remotas. El alojamiento recibe las solicitudes normales de los recursos web.

El navegador recuerda el perfil habitual, los horarios y los festivos. Con tu confirmación, IndexedDB conserva las asignaciones propias, cobertura, avisos de la hoja, cambios y notas. No conserva el Word, el XML, la lista de compañeros ni los archivos ICS. Puedes desactivar el guardado o borrar los datos de Saniturn desde Ajustes.

No hay copia de seguridad ni sincronización entre dispositivos. Mantén el documento original. Borrar datos del sitio, desinstalar la aplicación, usar navegación privada o la limpieza de espacio del navegador pueden provocar pérdida de datos. Utiliza un dispositivo de confianza. El perfil no es una contraseña. Las páginas del mismo origen pueden compartir almacenamiento aunque tengan rutas distintas.
