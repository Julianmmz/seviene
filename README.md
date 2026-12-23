# Se viene

App de tormentas para Argentina: dice si se viene, cuándo llega y cuánto dura.

- `collector/build.py`: baja GOES-19 (nubes y rayos) y WRF-SMN, calcula el movimiento y escribe `web/data/ahora.json` y `smn.json`.
- `collector/alertas.py`: lee las alertas y avisos a corto plazo oficiales del SMN (CAP) y corrige su huso horario.
- `collector/mapa.py`: genera una sola vez los límites (IGN / Natural Earth) y las localidades (Georef).
- `web/`: la app, estática e instalable.
- `.github/workflows/datos.yml`: actualiza los datos y publica en GitHub Pages cada 10 minutos. Requiere *Settings > Pages > Source: GitHub Actions*.

Correr en local:

    pip install -r collector/requirements.txt
    python collector/build.py
    python -m http.server -d web

## Límites conocidos
- Los modelos de Open-Meteo son gratis solo para uso no comercial.
- Sin radar: marca tormentas con rayos, no lloviznas. Medido contra radar en el noreste, el infrarrojo solo
  daba más de 80 % de falsas alarmas; por eso se exige que haya rayos cerca.
- Los avisos con la app cerrada son para uso personal: la app genera un código que se guarda como secreto
  `AVISOS` del repositorio (`AVISOS_2` para un segundo dispositivo), y `avisos/enviar.js` los manda en cada actualización. Dependen de la puntualidad del cron de GitHub.
- `web/data/aciertos.json` suma por día [mediciones, avisos cumplidos, falsos, tormentas sin aviso, error en minutos].
  La verdad de referencia es el propio satélite (nube fría con rayos), no lluvia medida en el suelo.
- Radares del SMN: requieren autorización. Al tenerla, reemplazan a `rain` en `build.py`.
