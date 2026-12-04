# LJ · Simulador láser

Visualizador 3D para programar cabezas láser DMX sin tener el equipo enfrente. Lee perfiles `.cp1` de PRO DMX (Sunstar) y muestra los haces en humo, la figura proyectada en la pared y el aro LED.

**Página:** https://hvrdscor3.github.io/simulador-laser/

## Cómo conectarlo con PRO DMX

1. Descarga este repositorio (botón **Code → Download ZIP**) y descomprímelo.
2. Doble clic en **`Iniciar puente.bat`**. Necesita [Node.js](https://nodejs.org). Deja esa ventana abierta.
3. En PRO DMX abre el **visor 3D** una vez. El puente lo cierra y toma su lugar.
4. Abre la página (se abre sola con el `.bat`, o usa el enlace de arriba). La píldora de arriba se pone verde: **PRO DMX en vivo**.

El puente también recibe **Art-Net** (UDP 6454, se anuncia como el nodo «LJ Simulador») y **sACN** (UDP 5568).

## Qué hace el puente (`server.js`)

- **PRO DMX:** su visor 3D escucha en `127.0.0.1:8021`. El puente saluda con el byte `0x01` desde el puerto 8022, y PRO DMX responde a 40 Hz con tramas `[0x06][universo][512 valores + 0x20]`. Funciona aunque PRO DMX tenga 0 universos Art-Net.
- **Art-Net / sACN:** recibe ArtDmx y E1.31 y contesta ArtPoll.
- Pasa todo al navegador por `http://localhost:8770/dmx` (Server-Sent Events). La página publicada se conecta ahí; Chrome puede pedir permiso de acceso a la red local.

## Modos de la página

- **Auto:** usa la señal en vivo cuando llega y, si no, los faders.
- **En vivo:** solo la señal de PRO DMX, Art-Net o sACN.
- **Manual:** solo los faders y el panel de botones.

## Límites

Las figuras internas del láser no vienen en el perfil ni en el manual, así que las que se dibujan son **aproximadas**. El número y el valor DMX de cada botón sí coinciden con PRO DMX. Movimiento, color, tamaño, rotación, zoom, estrobo y dimmer sí siguen los canales.

`build.js` genera `Simulador DMX.html`, un solo archivo con el perfil incluido para abrir con doble clic.
