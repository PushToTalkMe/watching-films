# PushToWatch

Совместный просмотр фильмов с Google Drive в приватной комнате с чатом.

- `server/` — uWebSockets.js, комнаты в памяти, синхронизация воспроизведения
- `app/` — клиент (Vite, обычный JS), упаковывается в .exe/.apk через Tauri
- `proto/room.proto` — протокол (protobuf), код генерируется в `shared/gen`
- `shared/` — сгенерированные типы и функции `encode*`/`decode*` для сервера и клиента

## Безопасность

- **Пароль доступа** (`ACCESS_PASSWORD` в `server/.env`) проверяет сервер. После входа устройство
  хранит токен (не пароль); смена пароля отзывает все токены. Не больше 5 неверных попыток
  в минуту с одного IP (`TRUST_PROXY=1`, если сервер за reverse proxy).
- **Сквозное шифрование** (`shared/crypto.js`): код комнаты — 128-битный секрет. Из него HKDF
  выводит id комнаты для сервера и ключ AES-256-GCM. Шифруются сообщения, имена, реакции и
  ссылка на фильм; длина скрыта дополнением до 32 байт. Сервер видит только шифротекст и
  открытые команды плеера (пуск/пауза/позиция). Код передаётся в `#` ссылки и на сервер
  не попадает.
- **Создатель комнаты** (секрет владельца хранится на его устройстве) — единственный, кто выбирает
  фильм и управляет воспроизведением. Проверяет сервер.
- **Одноразовые приглашения**: создатель жмёт «Пригласить» → ссылка `…/#<код>.<токен>`. Она пускает
  без пароля доступа, только в эту комнату, срабатывает один раз и истекает через 24 часа.
  В приложениях (без `VITE_PUBLIC_URL`) приглашение вставляется на экране пароля:
  «У меня есть приглашение». Неиспользованные приглашения хранятся в памяти сервера и пропадают
  при его перезапуске.
- Web Crypto работает только в защищённом контексте: HTTPS, `localhost` или установленное
  приложение. Открыть клиент с телефона по `http://<IP>:5173` не получится — используйте APK.
- Для продакшена сервер нужно поставить за TLS (`wss://`).

## Языки

English (по умолчанию), Русский, فارسی (справа налево). Строки — в `app/src/i18n.js`;
в разметке — атрибуты `data-i18n*`. Сервер присылает коды ошибок, клиент их переводит.

## Запуск

```sh
npm install
cp server/.env.example server/.env   # GOOGLE_API_KEY, ACCESS_PASSWORD
npm run dev                          # сервер :3001 + клиент http://localhost:5173
```

Тест сервера: `npm run test -w server` (с `ACCESS_PASSWORD` в окружении — вместе с проверкой пароля).

После изменения `proto/room.proto`: `npm run proto`.

## Десктоп (Windows, Tauri)

Нужны Rust (`winget install Rustlang.Rustup`) и Visual Studio C++ Build Tools.

```sh
npm run dev:desktop     # сервер + окно приложения с горячей перезагрузкой
npm run build:desktop   # установщик: app/src-tauri/target/release/bundle/nsis/*.exe
```

Собранное приложение подключается к серверу из `VITE_WS_URL` (см. `app/.env.example`),
без него — к `ws://127.0.0.1:3001/ws`.

## Android (Tauri)

Нужны JDK 21, Android SDK (platform 36/37, build-tools, NDK 28) и переменные
`JAVA_HOME`, `ANDROID_HOME`, `NDK_HOME`, плюс Rust-цели:
`rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`.
На Windows должен быть включён «Режим разработчика» (Tauri создаёт символические ссылки).

```sh
npm run build:android
# APK: app/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

Подпись релиза — `app/src-tauri/gen/android/keystore.properties` (не в git), ключ лежит
в `%USERPROFILE%\.android-keys\pushtowatch.jks`. **Ключ и пароль нужно сохранить**:
без них нельзя выпустить обновление поверх установленного приложения.

Проверка с сервером на ПК в локальной сети (ws:// без TLS):

```powershell
$env:VITE_WS_URL = "ws://<IP-ПК>:3001/ws"
$env:ORG_GRADLE_PROJECT_wfAllowCleartext = "true"
npm run build:android
```

Порт 3001 должен быть открыт в брандмауэре Windows.

## Продакшен (pushtowatch.online)

Сервер и клиент на одном домене за nginx с TLS.

```sh
npm ci                     # нужен git: uWebSockets.js ставится из GitHub; Node.js 22
npm run build              # клиент → app/dist → /var/www/pushtowatch
npm start                  # сервер (под systemd/pm2)
```

`server/.env`: `HOST=127.0.0.1`, `TRUST_PROXY=1`, `ACCESS_PASSWORD`, `GOOGLE_API_KEY`.

```nginx
server {
    listen 443 ssl http2;
    server_name pushtowatch.online;
    root /var/www/pushtowatch;
    location / { try_files $uri /index.html; }
    location /ws {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 3600s;
    }
}
```

### Вариант со скрытым IP: Cloudflare Tunnel

Сервер не открывает входящих портов (кроме SSH): `cloudflared` сам подключается к Cloudflare.
nginx слушает только localhost, сертификаты не нужны (TLS на стороне Cloudflare).

`server/.env`: `HOST=127.0.0.1`, `TRUST_PROXY=cloudflare`.

`/etc/nginx/sites-available/pushtowatch` (+ симлинк в `sites-enabled`, `nginx -t && systemctl reload nginx`):

```nginx
server {
    listen 127.0.0.1:8080;
    server_name pushtowatch.online;

    root /var/www/pushtowatch;
    gzip on;
    gzip_types text/css application/javascript image/svg+xml;

    location / {
        try_files $uri /index.html;
    }

    location /ws {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        # CF-Connecting-IP (реальный IP клиента) nginx передаёт серверу как есть
        proxy_read_timeout 3600s;
    }
}
```

```sh
cloudflared tunnel login
cloudflared tunnel create pushtowatch
cloudflared tunnel route dns pushtowatch pushtowatch.online
```

`/etc/cloudflared/config.yml`:

```yaml
tunnel: pushtowatch
credentials-file: /root/.cloudflared/<tunnel-id>.json
# TCP вместо QUIC (UDP): UDP/QUIC регулярно режется провайдерами и ТСПУ
protocol: http2
ingress:
  - hostname: pushtowatch.online
    service: http://127.0.0.1:8080
  - service: http_status:404
```

`sudo cloudflared service install`. Проверить, что туннель поднялся по HTTP/2:
`journalctl -u cloudflared | grep -i protocol` (должно быть `protocol=http2`).
Файрвол сервера: входящие только SSH (`ufw default deny incoming && ufw allow OpenSSH && ufw enable`).

### Настройка Cloudflare для домена

**1. Подключить домен** (бесплатного плана Free достаточно)

- dash.cloudflare.com → Add a domain → `pushtowatch.online` → план Free.
- У регистратора домена заменить NS-серверы на два, которые выдаст Cloudflare.
  Дождаться статуса **Active** (от нескольких минут до суток).
- Если у регистратора включён DNSSEC — сначала выключить, потом включить уже в Cloudflare
  (DNS → Settings → DNSSEC) и прописать DS-запись у регистратора.

**2. DNS** (DNS → Records)

- Запись для домена создаёт команда `cloudflared tunnel route dns …`:
  `CNAME pushtowatch.online → <tunnel-id>.cfargotunnel.com`, **Proxied (оранжевое облако)**.
- Удалить все `A`/`AAAA`-записи, указывающие на IP сервера (их добавляет импорт DNS при подключении
  домена). Ни одна запись не должна раскрывать IP Fornex — ни для `www`, ни для `mail`, ни для `ssh`.
- `www` (по желанию): `cloudflared tunnel route dns pushtowatch www.pushtowatch.online` и добавить
  `www.pushtowatch.online` в `ingress` и `server_name` nginx.

**3. SSL/TLS**

- Overview → режим шифрования **Full** (до сервера трафик идёт по туннелю, режим влияет мало, но
  `Flexible` не использовать).
- Edge Certificates:
  - **Always Use HTTPS** — On (никакого `http://` и голого `ws://`);
  - **Minimum TLS Version** — TLS 1.2;
  - **TLS 1.3** — On;
  - **Automatic HTTPS Rewrites** — On;
  - **HSTS** — включить после того, как всё заработало: max-age 6 месяцев, includeSubDomains,
    No-Sniff (отменить HSTS быстро нельзя — браузеры его запоминают).
  - **Encrypted ClientHello (ECH)** — если переключатель доступен, выключить: соединения с ECH
    к Cloudflare из России блокируются.

**4. Network**

- **WebSockets** — On (обязательно, без этого `/ws` не работает).
- **HTTP/3 (with QUIC)** — Off: QUIC (UDP) часто режется провайдерами, клиенты будут тратить время
  на попытки перед откатом на TCP.
- **0-RTT Connection Resumption** — Off.
- **IP Geolocation** — по желанию.

**5. Security** — ничего не должно мешать WebSocket и приложениям (.exe/.apk)

- Security → Bots → **Bot Fight Mode** — Off: он выдаёт JS-проверку, которую WebSocket-подключение
  пройти не может, и приложения не подключатся.
- Security → Settings → **Security Level** — Medium; режим **I'm Under Attack** не включать
  (ломает `/ws` по той же причине).
- **Browser Integrity Check** — можно оставить; если приложения перестанут подключаться — выключить.
- Защиту от подбора пароля делает сам сервер (по `CF-Connecting-IP`), дополнительный WAF не нужен.

**6. Speed / Caching** — чтобы Cloudflare не ломал клиент

- **Rocket Loader** — Off (переписывает загрузку JS-модулей и ломает приложение).
- Scrape Shield → **Email Address Obfuscation** — Off (переписывает HTML).
- Кэш: HTML Cloudflare по умолчанию не кэширует, файлы в `/assets/` имеют хеш в имени и кэшируются
  безопасно. После выкладки новой версии клиента — Caching → Configuration → **Purge Everything**,
  если старая версия ещё отдаётся.

**7. Проверка**

```sh
curl -sI https://pushtowatch.online | grep -iE 'HTTP/|server|cf-ray'   # 200, server: cloudflare
curl -sI http://pushtowatch.online | grep -iE 'HTTP/|location'         # 301 → https://
```

Открыть `https://pushtowatch.online` → DevTools → Network → WS: подключение к
`wss://pushtowatch.online/ws` в статусе **101 Switching Protocols**. Убедиться, что IP сервера нигде
не виден: `nslookup pushtowatch.online` должен возвращать только адреса Cloudflare.

Сборка приложений под этот домен:

```powershell
$env:VITE_WS_URL = "wss://pushtowatch.online/ws"
$env:VITE_PUBLIC_URL = "https://pushtowatch.online/"
npm run build:android   # или build:desktop
```

## Требования к видео

- MP4: видео H.264, звук AAC
- moov в начале файла: `ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4`
- Файл на Drive: доступ «Все, у кого есть ссылка»
