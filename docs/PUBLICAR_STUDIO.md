# Publicar HOLYai0wood Studio para verlo en tiempo real

El Studio completo (con datos locales, runs de GitHub y tokens) vive en el
puerto 3000. Para que cualquiera lo vea desde el navegador hay tres caminos:

## Comparación rápida

| | GitHub Pages (esta ruta) | Surge | Vercel |
|---|---|---|---|
| Qué publica | Snapshot estático (HTML + keyframes + estado.json) | Snapshot estático | App web real con funciones de servidor |
| Backend / datos en vivo | No: foto al momento de publicar | No: foto al momento | Sí, si se refactoriza el Studio a funciones serverless |
| Costo | $0 | Gratis incluso con dominio propio y certificados [1](https://surge.sh/pricing) | Hobby $0 solo personal/no comercial; Pro $20/mes por seat [2](https://www.sofast.host/blog/vercel-pricing/) [3](https://omidsaffari.com/blog/vercel-pricing/) |
| Cuenta/token | No (Actions con GITHUB_TOKEN) | Token de agente/CI en todos los planes [1](https://surge.sh/pricing) | VERCEL_TOKEN en Secrets |
| Límites clave | 1 GB de sitio Pages | Publicar 30 veces/15 min por dominio en gratis [1](https://surge.sh/pricing) | 100 GB transferencia y 1M invocaciones en Hobby [3](https://omidsaffari.com/blog/vercel-pricing/) |
| Esfuerzo para este proyecto | Bajo: `publicar-sitio.yml` ya está listo | Bajo: el bot publica el mismo snapshot con token | Alto: `gh` CLI, `~/.modal.toml` y archivos locales no existen en serverless; habría que rehacer APIs contra GitHub/Modal/Kaggle con tokens |

## Recomendación híbrida

1. **GitHub Pages hoy** (sin cuentas nuevas): el workflow `publicar-sitio.yml`
   construye el snapshot con `scripts/publicar_snapshot.mjs` y lo despliega.
   Solo falta el clic único de admin: *Settings → Pages → Build and deployment
   → Source: GitHub Actions*.
2. **Surge para dominio propio** cuando se quiera una URL tipo
   `pelicula.tudominio.com`: el bot puede publicar el mismo snapshot con un
   `SURGE_TOKEN` (scoped tokens para CI/agentes en todos los planes).
3. **Vercel después**, si el Studio se convierte en producto web con usuarios:
   ahí sí valen sus funciones, previews por PR y analítica, pagando Pro.

## Comandos

```bash
# Snapshot local (lo mismo que publica el workflow)
node scripts/produccion_estado.mjs --write
node scripts/publicar_snapshot.mjs --out=dist-sitio

# Surge (tras `npx surge login` una vez, o con SURGE_TOKEN)
npx surge dist-sitio --domain holyai0wood.surge.sh

# Vercel (sitio estático; para la app completa hace falta refactor)
npx vercel --prod dist-sitio
```

## Telegram del cerebro

1. Habla con **@BotFather** en Telegram, crea un bot y guarda el token.
2. Envíale `/start` a tu bot y obtén tu `chat_id` (p. ej. desde
   `https://api.telegram.org/bot<TOKEN>/getUpdates`).
3. Crea los Secrets del repo `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`.
4. El paso «Avisar por Telegram» del bot de producción enviará el parte con
   foto del keyframe de la dueña; sin credenciales el script no hace nada y
   no rompe el workflow (`scripts/telegram_notificar.mjs`).
   Alternativa sin GitHub: pega el token **nuevo** en el panel «Telegram del
   cerebro» del Studio (se guarda solo en el servidor, modo 600).
   **Si un token apareció en un chat o captura, rótalo con `/revoke` en
   BotFather antes de usarlo: ese token ya está quemado.**

Comandos desde tu teléfono (solo responde a tu chat autorizado):
`/estado`, `/qc`, `/siguiente`, `/refresh`, `/publicar`,
`/despachar_kaggle`, `/ayuda`. Funcionan en vivo mientras el Studio corre
(long-polling en el servidor) y en cada tick del bot en GitHub Actions
(`scripts/telegram_brain.mjs --once`, con el offset guardado en
`data/produccion/telegram_offset.json`).

## Presupuesto (cuentas claras)

- **Hoy (pruebas, tope $5):** Modal L4/A100 en pruebas ≈ $1–2 de lista contra
  el crédito Starter ($30/mes), $0 de bolsillo mientras no se pase el crédito.
- **Película completa (meta $15):** masters 1344p solo en planos héroe
  (kf01 hecho, kf02 en curso, kf11, kf13, kf15, kf14 ≈ $0.9–1.8 c/u en A100);
  el resto de la cola va por Kaggle $0. Nada de gastar el resto hasta que el
  kf02 validado en pantalla confirme calidad de video.
