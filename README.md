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

## Registro de canales

- **Guardar registro ahora** guarda nombres, faders, mutes, ganancia, 48V y HPF dentro de la app, con fecha y nota.
- El volcado completo de la consola (EQ, compresor, gate y envíos) se guarda en **Descargas/F26-Consola**. Con ese volcado se arma la fase 2, el EQ asistido.
- **Compartir** manda el resumen por WhatsApp, correo, etc.

---
Protocolo UCNet: librería abierta [`@featherbear/presonus-studiolive-api`](https://github.com/featherbear/presonus-studiolive-api) (MIT), empaquetada en `app/src/main/assets/www/ucnet.bundle.js`. El código del empaquetado está en `tools/`.
