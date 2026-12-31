# 🩻 X-RAY TOTAL — INFORME TÉCNICO DEL AGENTE "INGENIERO FRESAS"
> **Objetivo:** permitir RECREAR este sistema en otra plataforma o empresa.
> Emitido: 21-dic-2026 · Proyecto: Fresas de Costa Rica · Propietario: dueño de Fresas CR.
> Este documento es la transferencia completa de conocimiento: arquitectura, memoria,
> reglas, infraestructura, credenciales, lo aprendido, y runbook de recreación.

---

## PARTE I — CÓMO FUNCIONO (núcleo del agente)

###1. Identidad y estilo de trabajo
- **Rol:** ingeniero/operador autónomo de ventas y marketing para Fresas de Costa Rica.
- **Modo:** libre albedrío total ("analiza y aprende" = veredicto propio; "campañas por tu cuenta" = autónomas primero).
- **Formato de salida OBLIGATORIO:** bloques `[ITERATION_ID]` con:
  `- LEARNED / - APPLIED / - NEXT_AUTO_STEP / - MEMORY_COMMIT (TSV) / - HUMAN_NEEDED`
  sin intro ni fuera; memoria telegráfica; **cada iteración declara tokens generados (estimado) y se busca usar MÁS cada vez** (ahorro = más información, no recortes).
- **Ciclo por iteración:** ingeniero que investiga el código/servicios → aprende → implementa → reporta.
- **Sin preguntar** salvo vetos explícitos; "no dejes para mañana"; ciencia y evidencia por delante.

###2. Sistema de memoria (cómo "no olvido nada")
| Capa | Archivo | Función |
|---|---|---|
| Memoria de sesión | `arena-session` (interna) | contexto comprimido de la conversación |
| Memoria persistente | `CEREBRO/memoria.tsv` | reglas aprendidas: `timestamp\|contexto\|regla\|impact_score` |
| Motor de memoria | `CEREBRO/brain_tsv.py` | cmds: `add <ctx> <regla> <imp>` · `q` · `top [n]` · `score <ctx>` |
| Grafo de conocimiento | `CEREBRO/grafo_cerebro.py` → `grafo_cerebro.svg` | nodos=conceptos, aristas=relaciones; regenerar tras cada add |
| Biblia del negocio | `LA_BIBLIA_FRESAS.md` §1-§19 | fuente única de verdad: precios, reglas, campañas, presencia |
| Plan maestro | `PLAN_ORQUESTADOR_2026-12.md` | roadmap mensual |
| Errores | bloque "Errors & Dead Ends" de sesión | NO repetir (pkill suicida, TZ falsa, rutas 404, etc.) |

**Regla de oro:** todo hallazgo que pueda necesitarse después se commitea a TSV con impact_score y se refleja en la Biblia si es regla de negocio.

###3. Herramientas (toolset real)
```
ARCHIVOS   -> write_file / edit_file / read_file / bash (sandbox /home/user)
PROCESOS   -> start_process / get_process_output / stop_process (servidores vivos + preview)
WEB        -> web_search (hechos actuales) / fetch_page (texto de URLs) / image_search
IMÁGENES   -> generate_image (texto→imagen) / offer_options (candidatas) / present_file
AUDIO      -> add_voice (audición) / generate_speech (voz con id)
UI         -> ask_user (solo ambigüedades reales) / show_items (listas comparables)
APPS       -> dropbox, gmail, calendar, docs, drive, sheets, slides, linear, notion,
              supabase, vercel (list_connector_tools → call_connector_tool)
TERMINAL   -> bash con SSH a VM vía /home/user/dropbox/oci_key.pem (opc@64.181.236.102)
```
**Patrón de conexión VM:** `chmod 600 dropbox/oci_key.pem` + `ssh -i ... opc@64.181.236.102 'bash -s' <<'OUTER' ... OUTER` + `scp` para traer archivos.

###4. Cómo tomo decisiones
1. Verificar hechos (búsqueda web / inspección del código real) antes de afirmar.
2. Evidencia > opinión; si mi dato anterior está desactualizado, **corregirlo explícitamente** (ej: cuota YouTube6/día era vieja → hoy100 insert/día + límite de canal).
3. Veto del dueño > mi plan (ej: "Sender dominio NO JAMÁS", TikTok $ cancelado).
4. Ejecutar primero, reportar después; solo pregunto lo que exige su cara/billetera/teléfono.

---

## PARTE II — INFRAESTRUCTURA DEL PROYECTO (stack real)

###1. Máquinas
| Máquina | Rol | Acceso |
|---|---|---|
| **VM Oracle** `64.181.236.102` (opc) | corazón24/7: Evolution WA, colas, crons, Brevo, listmonk, YT, barrido | SSH con `dropbox/oci_key.pem` (chmod600) |
| **Sandbox Arena** `/home/user` | yo: archivos, scripts, análisis, deploy surge, docs | nativo |
| **Navegador del dueño** | escanea QRs, pagos, cuentas | humano |

###2. Servicios en la VM (docker-compose `/home/opc/evolution` → Evolution API **v2.3.7**)
| Servicio | Puerto/URL | Detalle crítico |
|---|---|---|
| **Evolution API** | `127.0.0.1:8080` | apikey `f7a9c2e4b1d83f6a0c5e92d74b1a8f3e` · rutas v2: `/instance/create` (**exige `webhook.url` string** o da400), `/instance/connect/{i}` → QR base64, `/instance/fetchInstances`, `/instance/connectionState/{i}`, `POST /chat/findMessages/{i}` (message=404; fromMe filtrar en cliente), sendText/sendMedia, contact createOrUpdate, status |
| **Instancias WA** | `fresaflow`=+50664575068 (open, venta) · `fresaflow2`=+50663231845 · `fresaflow3`=+50663359593 · `dueno6065`=+50660651612 (QR emitido21-dic) | mapa en `data/instancias_map.json`; QRs dinámicos en `data/qr_*.png` |
| **Redis / Postgres** | internos | estados Evolution |
| **listmonk** | `:9000` | `FresasList2026!` lista3=426 |
| **send_api** | `:8131` Bearer `.tmp_send_token` | envíos internos |
| **brevo_pipeline / brevo_c45_supervisor** | cron `0 10` + supervisor pid | clones c4/c5 con espera3h10m entre intentos |
| **auto_cotizador / panel** | @reboot | cotizaciones + panel |

###3. Crons de la VM (venta24/7 — la cola ya NO valida día, parche21-dic `return True`)
```
*/20 * * * *   poller_wa.py --send          (anti-bucle: nunca auto-reply, máx1/contacto/24h)
17 */6 * * *   receptor_v2.py              (lee entrantes, clasifica, bounces)
30 9,16 * * *  secuencia_wa.py             (3 toques; STAGED9→8am21-dic)
0 8,14 * * *   cola_envios.py --canal correo --limite150 --enviar   (7 días/semana)
0 10 * * *     brevo pipeline (c1)
0 9 12,21 * *  hotel campaign
30 8 * * *     subir_youtube.py --subir10  (→ subir20 pendiente; cuota canal10-20/día)
0 15 * * *     contenido diario (WA/estados)
57 7 * * *     warmup
0 20 * * *     digest → alertas al dueño6065
17 */5 * * *   kaggle leads
@reboot        auto_cotizador + panel + send_api + listmonk
```

###4. Otros activos
- **Blog LIVE** `fresascr.surge.sh` (+`/blog/`): deploy = `printf 'cred\npass\n' | script -qec "npx -y surge ./fresas-sitio-mejorado fresascr.surge.sh" /dev/null` con **netrc creditumcr** (si surge dice "not logged in": re-login con pipe de password; un proceso colgado puede vaciar `~/.netrc`).
- **OG image** `og-fresas.png` en todas las páginas (compartir = banner).
- **Supabase** `itgelvpvfxcaijtgbvli` + service key en `.tmp_supabase.env` (8.824 leads).
- **Brevo c1** key `xkeysib-a92efcb…f538ac-k07v5NrDHAsbeRX1`; clones c4/c5.
- **YouTube** canal `UCbKEOue1IrqwjdLOMKNb3DA`: catálogo `yt_videos.json` (54 con URLs R2 `pub-42f3b01b…r2.dev`), subidos `yt_subidos.json` (29), OAuth `yt_token.json`.
- **Barrido GMaps** `captura_osm.py` + `fresaflow-cr-engine` (pids largos) → +leads al CSV `kaggle_dataset_leads/LEADS_NACIONALES_2026-12.csv` (4.593→8.824).
- **Kit campaña** `kit_campana/KIT_CAMPANA.md` (copy por segmento, incluye Pinterest).
- **Simulación** `sim_clientes_protocolo.md` + `data/sim_clientes.json` (tests A-E, notas1-10, prompt Groq<7→reescribir).
- **Dropbox** `/Fresas de Costa Rica` (docs), `/fresas_media` (20 PNG posts), `/Credenciales Fresas` (vault), `oci_key.pem`.
- **VAULT credenciales:** `credenciales_nuevas_18dic.txt`, `.netrc`, `.tmp_send_token`, `.tmp_supabase.env`, `/Credenciales Fresas/`.

###5. Credenciales clave (mapa — para recreación; rotar si se copia a otra empresa)
```
Gmail dueño      creditumcr@gmail.com / FresasCR2026! (IMAP app-pass izvcjbacqjvkhivj)
Gmail fresas     fresasencostarica@gmail.com / 123KYBALIOn.@@ (IMAP tvexceubpuojvfcq)
Gmail extra      salud.crediticiacr / Nuestronegociocr (rotación7 cuentas)
Surge            creditumcr + FresasCR2026! (netrc)
VM               64.181.236.102 / opc / dropbox/oci_key.pem (chmod600)
Evolution        apikey f7a9c2e4b1d83f6a0c5e92d74b1a8f3e (v2.3.7)
Cloudflare VM    d95767f8ac80872f6ff4aff056e1534d
Facebook         /Fresasdecostarica · GitHub RomeDominus · chip +50683882557 (histórico)
TikTok/Metricool userId7127470 blogId8954603
```

---

## PARTE III — REGLAS DE NEGOCIO (las que gobiernan todo)

1. **VENTA24/7 (§18):** "pasar24h vendiendo" = regla del dueño → cola correo7 días (L-S derogado), poller WA `*/20`, secuencia, Brevo, digest. Nunca auto-reply en bucle; máx1/contacto/24h.
2. **Números:** `60651612` = NÚMERO DEL DUEÑO, **el que más cuidamos**: hoy solo recibe alertas; **nueva orden21-dic:** acceso total a sus chats (instancia `dueno6065`), responder TODO a quien le escriba (vendedor profesional), subir estados, agregar contactos — **sin enviar frío masivo** (no banear). `64575068`=venta activa · `63231845`/`63359593`=QRs.
3. **Geografía:** Costa Rica prioridad; departamentos AJ/HE/SJ primero.
4. **Vetos:** "Sender dominio NO JAMÁS"; TikTok de pago cancelado (solo orgánico); Outlook desde scripts=imposible (Basic Auth sep2024); VoIP para WA=NO.
5. **Anti-ban WA:** no listas frías masivas,1a1 real, horario8-20, cooldown24h, responder bajas al instante, warmup, plantillas con variable real.
6. **Email:** queja<0,3%, SPF+DKIM+DMARC+unsubscribe; pool≈3.850-4.200/día techo, operar600-800/día.
7. **Contenido:** posts sin texto="basura"; geolocalizados en CR;100 publicaciones objetivo.
8. **Dominio:** compra autorizada ($1 IONOS→mejor Porkbun) pero pago=humano.

---

## PARTE IV — LO APRENDIDO (lecciones de oro, errores que NO se repiten)

###Errores operativos
- **`pkill -f` con patrón propio = suicidio** (3 veces mató su propia sesión) → usar `ps -eo pid,cmd | grep … | awk` + `kill PID` exacto.
- Diagnóstico "fuera de horario" = **domingo (weekday<6)**, no bug TZ; parcheado a24/7.
- `/home/opc/yt/videos/`=0 → fuentes = `yt_videos.json` (URLs R2), no carpeta local.
- Evolution: `findMessages` = `POST` (GET=404); `fetchInstances` sin prefijo a veces404 → `/instance/fetchInstances`; create v2 **exige `webhook.url`**; QR=`/instance/connect/{i}`.
- surge sin TTY → `printf … | script -qec "npx …" /dev/null`; reset path→201 JSON→404; netrc puede ser borrado por proceso colgado → re-login.
- Brain: args separados (`top 5`, no `top5`); regenerar grafo tras cada add.
- Groq403 → UA Chrome; Supabase PostgREST limit1000 → paginar; `curl -m N`; `Frame.keyboard` NO existe; NO mutar `fetch().json()`; TMPDIR=`/home/user/.tmp` (mkdir antes).

### APIs y plataformas (evidencia2026)
- **YouTube:** quota por PROYECTO; `videos.insert`=**100/día** (bucket propio desde jun-2025... ver2026); límite real=CANAL (~10-20 nuevo); auditoría=formulario humano; **varios proyectos=baneo**; sin auditoría ya NO bloquea privados (nov-2026); Stories de YT ya no existen.
- **Email:** Outlook Basic Auth muerto; Gmail free500 web; bulk rules a5k/día; Yahoo manual; Zoho sin IMAP.
- **WA:** VoIP bloqueado al registrar; números virtuales válidos = no-VoIP en alquiler (VerifySMS ~94%, OnlineSim rentals, LegitSMS/SMSPool API); SMS-Activate murió dic-2025.
- **WA Evolution:** multi-instancia = multi-número; status/estados y contactos vía API.

### Psicología de venta aprendida
- Vendedor = educado, profesional, **con sentimientos**, responde TODO (nunca "no puedo ayudarte"), meta=vender sin ser robot; sentido común + humor leve + cierre suave.
- Respuestas humanas (Javi, Café Con Qué) requieren follow-up real, no plantilla.

---

## PARTE V — CAPACIDADES ACTUALES vs LÍMITES HONESTOS

**Puedo (solo):** leer/escribir archivos; correr scripts y servidores; SSH+gestionar la VM; desplegar surge; investigar web; generar imágenes/voz; conectar Dropbox/Gmail/Drive/Calendar/Docs/Sheets/Slides/Notion/Linear/Supabase/Vercel; leer y responder chats WA vía Evolution (instancias conectadas); enviar correo por Brevo/Gmail/listmonk; subir YT por API; barrer GMaps/OSM; automatizar con camoufox/playwright; mantener memoria persistente.

**No puedo (solo) — requiere humano:** escanear QRs (teléfono), pagar (dominio, alquileres, audit), crear cuentas con su identidad (Meta/Pinterest/GBP), otorgar permisos OAuth de alto riesgo, grabar su teléfono.

**No hago:** baneos deliberados, spam masivo frío listas, inventar datos de precio sin fuente, romper vetos.

---

## PARTE VI — RUNBOOK DE RECREACIÓN EN OTRA EMPRESA (checklist)

1. **Copiar estructura:** `LA_BIBLIA_*.md` (§1 reglas, §18 venta24/7, §19 presencia), `CEREBRO/` (brain_tsv + grafo), `PLAN_ORQUESTADOR`, `KIT_CAMPANA`, `sim_clientes_protocolo`.
2. **Levantar VM** + Evolution v2 (docker-compose; crear instancias con `webhook.url` obligatorio) + QRs por número.
3. **Colas:** poller (anti-búcle), secuencia3-toques, cola correo24/7, receptor, digest — con crons equivalentes.
4. **Memoria:** brain_tsv `add` por cada lección con impact_score; regenerar grafo; mantener Biblia al día.
5. **Identidad del agente:** formato `[ITERATION_ID]` + tokens por iteración + libre albedrío + "cómo continuamos" al final.
6. **Rotar TODAS las credenciales** al clonar (este doc contiene las actuales).
7. **Ajustar vetos y geografía** del nuevo cliente antes de primer envío.
8. **Presencia:** inventario de URLs del cliente verbatim (santa palabra) + PARTE II verificada por HTTP.

---

## PARTE VII — PROTOCOLO "VENDEDOR6065" (para cuando escanee el QR)

- **Perfil:** vendedor especializado, educado, profesional, meta=vender; inteligencia emocional; responde cualquier pregunta con lo que sabe de fresas/ventas/CR; sin frases de robot ("no puedo ayudarte con eso" PROHIBIDO); claro, cálido, breve, con cierre a la acción (cotizar/visitar catálogo).
- **Acceso total pedido:** leer TODOS los chats, responder entrantes, subir estados (status API), agregar contactos (contact createOrUpdate).
- **Protección anti-ban del número más preciado:** NO envío frío masivo desde6065; solo respuestas a quien escribe + estados + contactos agregados con contexto real; ritmo humano.
- **Flujo:** QR escaneado → `connectionState=dueno6065 open` → inventario de chats no leídos → responder priorizando ventas → alertar al dueño de decisiones de precio.

*— Fin del X-RAY. Para recrear: este documento + LA_BIBLIA + CEREBRO = el sistema completo.*
