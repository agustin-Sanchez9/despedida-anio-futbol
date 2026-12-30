# Torneo de fin de año

App web para llevar un mini torneo de fútbol de 4 equipos con 7 jugadores: posiciones, partidos, goleadores y cronómetro. Todos ven los cambios al instante; para editar hace falta el PIN.

## Usarla en tu computadora

```
npm install
npm run dev
```

Abrí http://localhost:3000. Sin configurar nada, el PIN es `1234` y los datos se guardan en `data/torneo.json`.

Tests: `npm test`

## Usarla con Docker

```
docker compose up -d --build
```

Abrí http://localhost:3000. Los datos quedan en el volumen `datos` y sobreviven a reinicios y reconstrucciones (`docker compose down -v` los borra).

El PIN es `1234`. Para cambiarlo, creá un archivo `.env` al lado de `compose.yaml` y repetí el comando:

```
EDITOR_PIN=tu-pin
```

Ahí también se pueden definir `HOST_PORT` (si el 3000 está ocupado), `DATABASE_URL` (para usar Supabase en lugar del volumen) y `SESSION_SECRET` (un texto largo al azar, para no tener que reingresar el PIN tras cada reinicio).

## Publicarla

### 1. Supabase

1. Creá un proyecto en Supabase y guardá la contraseña de la base.
2. Tocá **Connect** y copiá la cadena de **Session pooler** (puerto 5432). No uses la conexión directa: va por IPv6 y Render no la admite.
3. Reemplazá `[YOUR-PASSWORD]` por la contraseña. Si tiene símbolos como `@`, `#` o `/`, conviene generar una solo con letras y números.

La tabla se crea sola la primera vez.

### 2. Render

1. Subí el repositorio a GitHub.
2. En Render: **New > Blueprint** y elegí el repositorio (usa `render.yaml`).
3. Completá las variables:
   - `DATABASE_URL`: la cadena de Supabase.
   - `EDITOR_PIN`: el PIN para editar. Mejor de 6 dígitos y que no sea 1234.

### El día del torneo

- El plan gratis de Render duerme la app tras 15 minutos sin uso. Abrila un minuto antes.
- Supabase gratis pausa los proyectos tras una semana sin actividad. Si pasó, reactivalo desde su panel.
- No publiques cambios de código con un partido en juego.

## Cambiar los logos de los trofeos

Reemplazá el PNG en `public/logros` con el mismo nombre y ejecutá `npm run logos`. Eso genera las copias livianas de `public/logros/web`, que son las que usa la app.

## Cómo se arma el torneo

El orden son 12 partidos: dos ruedas de 6 en las que todos juegan contra todos. Según la duración se repiten ruedas completas, y se puede elegir sumar los partidos que entren en el tiempo sobrante.
