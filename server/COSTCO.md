# Precios de socio Costco

Fuente: https://t.me/s/costco_gasolineras. Es un canal público de un particular,
no una fuente oficial de Costco. Se toma Diesel para Gasóleo A y Gas95 para
Gasolina 95, manteniendo los nombres de la aplicación. Gas98 se ignora.

## Primera importación e histórico

```powershell
npm run sync:costco:history
```

Recorre secuencialmente el archivo público, con una pausa entre páginas, y guarda
`data/costco-prices.json` mediante escritura atómica. No se vuelve a recorrer todo
el archivo a diario. Cada registro conserva la estación, ambos precios, el ID,
la fecha de actualización y el enlace del mensaje. Los formatos antiguos se leen
sin tomar los precios entre paréntesis. No se inventan días sin publicación ni
precios anteriores a la apertura de una estación.

El gráfico utiliza el último mensaje de cada día (Europe/Madrid) y la tarjeta el
último mensaje disponible de la estación. Los mensajes del canal sustituyen la
estimación solo donde hay un registro identificado por ID de estación.

## Desarrollo local

`npm run dev` y `npm run preview` sirven `/api/costco-prices` desde ese archivo,
sin llamar a Telegram por visitante. Mientras el proceso esté arrancado, una
comprobación local del reloj ejecuta la sincronización una vez a las 23:00 de
Europe/Madrid. La comprobación del reloj no hace peticiones de red.

Si el proceso está apagado a esa hora, no puede ejecutar tareas. Para un equipo
encendido permanentemente puede programarse `npm run sync:costco` con el
Programador de tareas de Windows a las 23:00 (zona horaria del equipo: Madrid),
en lugar de depender del servidor de desarrollo.

Consulta manual explícita, por ejemplo para verificar la extracción:

```powershell
npm run sync:costco
```

Si falla la consulta, se conserva el archivo anterior y se registra el error.
La interfaz muestra la fecha publicada y un aviso en el histórico; el botón de
reintento de la web solo relee el archivo, no fuerza consultas a Telegram.

## Producción: Cloudflare Worker

El Worker existente incluye el endpoint y el programador, pero hay que desplegarlo
y configurar almacenamiento persistente. No basta con subir el frontend estático.

1. Crear un namespace KV con `npx wrangler kv namespace create COSTCO_PRICES`.
2. Copiar `server/wrangler.example.toml` a una configuración propia y sustituir
   el ID por el devuelto por Cloudflare.
3. Desplegar con `npx wrangler deploy --config server/wrangler.toml`.
4. Enrutar `/api/*` de la web a ese Worker.

Los disparos UTC de las 21:00 y 22:00 se filtran por Europe/Madrid: solo uno
consulta Telegram a las 23:00 locales, incluyendo el cambio de hora. La fecha
del intento se persiste en KV incluso si falla, sin reintentos automáticos
adicionales ese día. El JSON importado se incluye como semilla del primer despliegue.
Sin KV se puede leer esa semilla, pero se informa de que la sincronización
diaria está pendiente de configuración. Respeta las condiciones de Telegram
y solicita autorización al responsable del canal para republicar su contenido.

Una pestaña abierta relee el archivo a partir de las 23:02 para recoger la
sincronización; esta lectura tampoco consulta Telegram.
