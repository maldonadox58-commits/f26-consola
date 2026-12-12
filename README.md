# F-26 Consola

App Android para la **PreSonus StudioLive 16R Serie III**. Se conecta por red, como UC Surface, y muestra los 16 canales en vivo: nombre, fader en dB, mute, 48V, HPF, ganancia y medidores. Trae el **Registro de canales** para guardar el estado de la consola en cada toque.

**Fase 1: solo lectura.** La app no cambia nada en la consola.

## Descargar la APK

👉 **[F26-Consola.apk](../../releases/latest/download/F26-Consola.apk)**

Cada cambio que se sube a este repositorio compila una APK nueva sola, en la pestaña Actions. Al actualizar, la instalas encima de la anterior y conserva tus registros.

## Conectar

1. Conecta la 16R al router con cable, por el puerto **Control** de atrás.
2. Conecta el teléfono al Wi-Fi de ese router.
3. Abre F-26 Consola y toca **Conectar**. La app busca la consola sola. Si no la encuentra, escribe la IP de la consola, que aparece en UC Surface › Settings › Networking.

El botón **Demo** muestra la app funcionando sin consola.

## Main L&R (dinámica)

Pestaña **Main**: aplica los presets de F-26 Dinámica (orquesta en vivo, voz al frente, bus de mezcla, mastering suave, evento grande) al compresor y al limitador del Fat Channel del Main. El umbral sale del pico real del Main; con **Automático** lo mantiene moviéndolo de a 3 dB. Todo se deshace con **Deshacer**.

## Modo Harrison

Pestaña **Harrison**: lleva el Fat Channel de cada canal al estilo de una consola Harrison 32 Series — EQ ancho y musical, HPF por instrumento y compresión suave 2:1 con soft knee — según el nombre del canal (voz, coros, metales, bajo, piano, güira, percusión). La pista de música no se toca. Intensidad de 25 % a 150 %. Todo entra como un solo cambio: **Deshacer** lo quita completo (A/B). En **Main** hay además el preset **Bus Harrison**, y en la misma pestaña Harrison se puede aplicar el **Bus Harrison a los monitores** (Aux 1–6, con sus nombres): mismo color, con menos aire para evitar feedback y sin subir ganancia.

## Óptico F-26

Pestaña **Óptico**: un "plugin virtual" con las perillas de un compresor óptico de válvulas (estilo CL 1A): Threshold, Ratio, Attack, Release, Gain, FIXED/MANUAL e IN/OUT, con aguja de reducción. El sonido lo hace el compresor del Fat Channel de la 16R, sin latencia. **FIXED** usa el attack/release automático de la consola; **MANUAL** usa las perillas. Presets para voz principal, coros, metales, bajo y piano, con umbral calculado del pico real del canal, y un botón para ponerlo en todos los canales por nombre. Respeta el compresor cargado en cada canal: con el **Tube** (color de válvula) los presets y las perillas mueven su Peak Reduction y Gain; con el estándar usan todas las perillas; el **FET** queda pendiente de calibrar. Botones para pasar el canal a Tube o a estándar. Todo se deshace con **Deshacer**.

## Registro de canales

- **Guardar registro ahora** guarda nombres, faders, mutes, ganancia, 48V y HPF dentro de la app, con fecha y nota.
- El volcado completo de la consola (EQ, compresor, gate y envíos) se guarda en **Descargas/F26-Consola**. Con ese volcado se arma la fase 2, el EQ asistido.
- **Compartir** manda el resumen por WhatsApp, correo, etc.

---
Protocolo UCNet: librería abierta [`@featherbear/presonus-studiolive-api`](https://github.com/featherbear/presonus-studiolive-api) (MIT), empaquetada en `app/src/main/assets/www/ucnet.bundle.js`. El código del empaquetado está en `tools/`.
