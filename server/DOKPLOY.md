# Desplegar la web y los datos precalculados con Dokploy

El repositorio incluye un servidor de producción (`server/app.js`) y un
`Dockerfile`. No se ha accedido al servidor remoto ni se ha cambiado Dokploy.

## Demostración local

```powershell
npm run sync:national
npm run build
npm start
```

Abrir http://localhost:3000. En desarrollo sigue disponible `npm run dev`,
normalmente en http://localhost:5173.

Si ya está activo el servidor de desarrollo, usar `npm start -- --no-jobs`
para la demostración de producción sin duplicar las tareas programadas.

El servidor sirve `dist`, `/api/national-averages`, `/api/costco-prices` y el
proxy de MITECO que necesitan las estaciones y sus históricos. La respuesta
nacional contiene las dos series (1 y 5 años), no los listados nacionales.
Los recursos de texto se comprimen con gzip.

## Qué configurar en Dokploy

1. Subir estos cambios y los archivos semilla de `data/` a GitHub. Revisar
   previamente los demás cambios locales del repositorio; no se ha hecho push
   ni commit automáticamente.
2. En la aplicación, elegir el constructor **Dockerfile**, con `Dockerfile`
   en la raíz. No usar un despliegue que sirva únicamente archivos estáticos.
3. Configurar el dominio apuntando al puerto interno **3000**.
4. Añadir un **volumen persistente** montado en `/app/storage`. Debe permitir
   escritura al usuario del contenedor (UID/GID 1000). No montar el volumen
   encima de `/app/data`, ya que esa carpeta contiene las semillas.
5. Mantener `DATA_DIR=/app/storage` y `PORT=3000` (ya definidos en el Dockerfile).
   La zona horaria de las tareas se calcula explícitamente como `Europe/Madrid`;
   no depende de la zona del host.
6. Empezar con **una réplica**. La exclusión de sincronizaciones es por proceso;
   no configurar varios contenedores escribiendo el mismo volumen.
7. Desplegar desde GitHub y comprobar:
   - `/api/health`: `{"status":"ok"}`.
   - `/api/national-averages`: series, fecha reciente y `missingDates: []`.
   - `/api/costco-prices`: precios y publicaciones guardados.
8. Volver a desplegar y confirmar que los datos en el volumen siguen presentes.

No hace falta configurar el Worker de Cloudflare si se usa este servidor Node.
Tampoco se necesita Hermes ni una sesión SSH permanente.

## Programación y persistencia

- Media nacional: **06:00 Europe/Madrid**, para consultar el snapshot de ayer.
- Costco: **23:00 Europe/Madrid**, como se acordó.
- El proceso solo comprueba el reloj cada minuto; esa comprobación no consulta
  MITECO ni Telegram. Se registra un intento diario por tarea, incluso si falla.
- Las peticiones de los visitantes solo leen los JSON guardados. Cambiar entre
  1 y 5 años no hace otra consulta a MITECO ni otra descarga de la serie.
- Las semillas incluidas permiten mostrar datos desde el primer despliegue.
  Después se escribe en el volumen, que sobrevive a los deployments.
- Si el contenedor está apagado durante toda la hora programada, la tarea se
  ejecutará en la siguiente jornada. Se puede sincronizar manualmente desde
  la terminal del contenedor con `node server/sync-national.js` o
  `node server/sync-costco.js`. No ejecutar varios sincronizadores a la vez.
- Una pestaña abierta relee el JSON nacional a partir de las 06:02 y Costco
  a partir de las 23:02. Son lecturas del archivo, no consultas a las fuentes.

## Cómo se calcula la media nacional

La importación inicial necesita unas 30 fechas distintas y dos productos por
fecha. Es una operación de servidor, no forma parte de la carga de la web.
El pool procesa como máximo tres fechas simultáneas.

La serie de 1 año tiene hasta 13 puntos: ayer y 12 fechas mensuales de calendario.
La de 5 años tiene hasta 21: ayer y 20 fechas trimestrales de calendario.
Las fechas históricas no se desplazan cada día. En un día normal solo se consulta
el nuevo snapshot de ayer (dos respuestas); al cambiar de mes o trimestre pueden
aparecer algunas fechas de calendario nuevas.

Se promedian los precios positivos y finitos de `PrecioProducto`, por separado
para cada producto. No se aplican descuentos de socio ni estimaciones de Costco
a la media nacional oficial de MITECO.

La caché de snapshots se guarda en `national-snapshots.json` y la respuesta pequeña
en `national-averages.json`. Las escrituras son atómicas. Si una fecha falla,
se conservan los datos válidos y, cuando existe, el último punto reciente conocido,
con su fecha original y un aviso. No se cambia su fecha para simular actualidad.

## Rendimiento

### Históricos individuales compartidos

`/api/station-history?province=28&station=9001` prepara bajo demanda 26
snapshots provinciales (ayer y fechas quincenales fijas) y devuelve únicamente
los precios de la estación solicitada. Mientras se prepara responde HTTP 202
con progreso; el navegador relee el estado cada segundo y puede cancelar su
espera sin cancelar el trabajo compartido.

La caché compacta se escribe atómicamente en
`DATA_DIR/station-history/{provincia}.json`, dentro del mismo volumen persistente.
No guarda direcciones ni respuestas completas de MITECO. Las estaciones de la
misma provincia y todos los visitantes reutilizan esos snapshots. Hay un máximo
global de tres descargas simultáneas y cuatro provincias preparándose; las demás
reciben una respuesta de servidor ocupado. Los fallos no se guardan como precios
vacíos y se pueden reintentar tras una pausa de un minuto.

No se recorren las 52 provincias ni se actualizan provincias sin visitas.
La primera consulta del día añade ayer; las quincenas anteriores se reutilizan.
Se conservan como máximo 26 snapshots por provincia, más el último reciente
conocido si falla su sustituto. Una estación ausente tiene precios `null`, no cero.
Costco conserva su histórico independiente de Telegram.

La carga inicial precarga un JSON de aproximadamente 4 KB (alrededor de 1 KB
comprimido). El gráfico nacional usa SVG ligero para sus 13 o 21 muestras,
sin descargar Chart.js; los históricos por estación conservan Chart.js bajo
demanda. El mapa no bloquea la consulta con una pantalla de carga global.
El navegador conserva la última serie válida para visitas posteriores y fallos
temporales.

El objetivo de menos de 3 segundos debe comprobarse también con el dominio real,
TLS, la red del usuario y el hardware de destino. Una medición local no es una
garantía universal. Los archivos `national-speed-results.json` de las pruebas
Playwright registran el perfil y los tiempos observados.
