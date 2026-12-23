# Se viene

App de tormentas para Argentina: dice si se viene, cuándo llega y cuánto dura.

- `collector/build.py`: baja GOES-19 (nubes y rayos) y WRF-SMN, calcula el movimiento y escribe `web/data/ahora.json` y `smn.json`.
- `collector/mapa.py`: genera una sola vez los límites (IGN / Natural Earth) y las localidades (Georef).
- `web/`: la app, estática e instalable.
- `.github/workflows/datos.yml`: actualiza los datos y publica en GitHub Pages cada 10 minutos. Requiere *Settings > Pages > Source: GitHub Actions*.

Correr en local:

    pip install -r collector/requirements.txt
    python collector/build.py
    python -m http.server -d web

## Límites conocidos
- Sin radar: marca tormentas con rayos, no lloviznas. Medido contra radar en el noreste, el infrarrojo solo
  daba más de 80 % de falsas alarmas; por eso se exige que haya rayos cerca.
- Los avisos funcionan con la app abierta. Con la app cerrada hace falta un servidor de Web Push.
- Radares del SMN: requieren autorización. Al tenerla, reemplazan a `rain` en `build.py`.
