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
  фильм, перематывает, приглашает и очищает чат. Поставить на паузу и продолжить может любой
  участник — для всех. Проверяет сервер.
- **Одноразовые приглашения**: создатель жмёт «Пригласить» → ссылка `…/#<код>.<токен>`. Она пускает
  без пароля доступа, только в эту комнату, срабатывает один раз и истекает через 24 часа.
  В приложениях (без `VITE_PUBLIC_URL`) приглашение вставляется на экране пароля:
  «У меня есть приглашение». Неиспользованные приглашения хранятся в памяти сервера и пропадают
  при его перезапуске.
- Web Crypto работает только в защищённом контексте: HTTPS, `localhost` или установленное
  приложение. Открыть клиент с телефона по `http://<IP>:5173` не получится — используйте APK.
- Для продакшена сервер нужно поставить за TLS (`wss://`).

## Языки

English (по умолчанию), Русский, فارسی и العربية (оба справа налево). Язык выбирается
в выпадающем списке на приветственном экране и в шапке комнаты, выбор запоминается. Строки — в `app/src/i18n.js`;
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

Сервер и клиент на одном домене. Два варианта: **А** — напрямую через nginx (IP сервера открыт),
**Б** — через Cloudflare Tunnel (IP скрыт). Общая часть одинаковая.

### Общее: сервер и клиент

Ubuntu 22.04/24.04, Node.js 22 LTS, git (uWebSockets.js ставится из GitHub).

```sh
sudo useradd --system --create-home --shell /usr/sbin/nologin pushtowatch
sudo -u pushtowatch git clone <repo> /home/pushtowatch/app
cd /home/pushtowatch/app
sudo -u pushtowatch npm ci
sudo -u pushtowatch npm run build                 # клиент → app/dist
sudo mkdir -p /var/www/pushtowatch
sudo rsync -a --delete app/dist/ /var/www/pushtowatch/
sudo -u pushtowatch cp server/.env.example server/.env   # заполнить, см. ниже
sudo chmod 600 server/.env
```

`server/.env`:

```
PORT=3001
HOST=127.0.0.1               # сервер доступен только через nginx
TRUST_PROXY=1                # вариант А; для варианта Б — cloudflare
ACCESS_PASSWORD=…
GOOGLE_API_KEY=AIzaSy…
```

Запуск под pm2 — конфиг в репозитории: [server/ecosystem.config.cjs](server/ecosystem.config.cjs).
Комнаты хранятся в памяти процесса, поэтому сервер работает **ровно в одном экземпляре**
(`fork`, `instances: 1`) — кластерный режим pm2 (`-i max`) не использовать.

```sh
sudo npm install -g pm2
cd /home/pushtowatch/app/server
sudo -u pushtowatch -H pm2 start ecosystem.config.cjs
sudo -u pushtowatch -H pm2 save                      # запомнить список процессов
# автозапуск после перезагрузки (pm2 сам создаст службу pm2-pushtowatch):
sudo env PATH=$PATH:/usr/bin pm2 startup systemd -u pushtowatch --hp /home/pushtowatch
```

```sh
sudo -u pushtowatch -H pm2 status
sudo -u pushtowatch -H pm2 logs pushtowatch          # лог: "Server: http://127.0.0.1:3001"
sudo -u pushtowatch -H pm2 restart pushtowatch
```

Обновление: `git pull && npm ci && npm run build`, `rsync` статики,
`sudo -u pushtowatch -H pm2 restart pushtowatch`.

Логи pm2 копятся бесконечно — включить ротацию:
`sudo -u pushtowatch -H pm2 install pm2-logrotate`.

### Вариант А: напрямую через nginx (TLS 1.2/1.3, только TCP, без QUIC)

Снаружи открыты только 443 (HTTPS + WSS) и 80 (редирект на HTTPS и выпуск сертификата).
QUIC/HTTP3 не используется: в конфиге нет `listen … quic` и заголовка `Alt-Svc`, поэтому
браузеры даже не пытаются слать UDP — весь трафик выглядит как обычный HTTPS по TCP.

**1. Файрвол** — UDP/443 не открываем вообще:

```sh
sudo ufw default deny incoming
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

**2. nginx и сертификат Let's Encrypt:**

```sh
sudo apt install nginx certbot
sudo mkdir -p /var/www/letsencrypt
sudo openssl dhparam -out /etc/nginx/dhparam.pem 2048   # для DHE-шифров TLS 1.2
```

Сначала временный конфиг только на 80 — чтобы certbot смог получить сертификат:

```nginx
# /etc/nginx/sites-available/pushtowatch
server {
    listen 80;
    listen [::]:80;
    server_name pushtowatch.online;
    access_log off;                          # без журнала IP и времени запросов
    error_log /var/log/nginx/error.log crit;
    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
}
```

```sh
sudo ln -s /etc/nginx/sites-available/pushtowatch /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/letsencrypt -d pushtowatch.online \
     --deploy-hook "systemctl reload nginx"
```

Продление сертификата certbot делает сам (systemd-таймер), `--deploy-hook` перезагружает nginx.

**3. Боевой конфиг** — заменить `/etc/nginx/sites-available/pushtowatch` целиком:

```nginx
# WebSocket: Connection: upgrade только для запросов с Upgrade
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      close;
}

# HTTP → HTTPS (и выпуск/продление сертификата)
server {
    listen 80;
    listen [::]:80;
    server_name pushtowatch.online;
    access_log off;                          # без журнала IP и времени запросов
    error_log /var/log/nginx/error.log crit;

    location /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 301 https://$host$request_uri; }
}

server {
    # Только TCP. Без "listen 443 quic" — HTTP/3/QUIC (UDP) выключен.
    # Синтаксис для nginx 1.24 (Ubuntu 24.04). Для nginx ≥ 1.25.1 можно писать
    # "listen 443 ssl;" + отдельной строкой "http2 on;" (старый вариант там тоже работает,
    # только с предупреждением).
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name pushtowatch.online;
    access_log off;                          # без журнала IP и времени запросов
    error_log /var/log/nginx/error.log crit;

    # --- TLS ---
    ssl_certificate     /etc/letsencrypt/live/pushtowatch.online/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/pushtowatch.online/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384;
    ssl_prefer_server_ciphers off;
    ssl_dhparam /etc/nginx/dhparam.pem;
    ssl_session_cache shared:TLS:10m;
    ssl_session_timeout 1d;
    ssl_session_tickets off;
    ssl_early_data off;         # без 0-RTT (повторяемые запросы)
    # OCSP stapling не включаем: Let's Encrypt с 2025 года не поддерживает OCSP.

    # --- Заголовки ---
    server_tokens off;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header X-Frame-Options DENY always;
    # Alt-Svc НЕ добавлять: он приглашает браузер перейти на QUIC.

    # --- Клиент (статика) ---
    root /var/www/pushtowatch;
    index index.html;
    gzip on;
    gzip_types text/css application/javascript image/svg+xml application/json;

    location / {
        try_files $uri /index.html;
        add_header Cache-Control "no-cache" always;   # index.html всегда свежий
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    location /assets/ {
        # имена файлов с хешем — можно кэшировать навсегда
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }

    # --- WebSocket → сервер ---
    location = /ws {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        # Ровно IP клиента (не дописывать к присланному): подделать заголовок нельзя,
        # сервер берёт его для защиты от подбора пароля (TRUST_PROXY=1).
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_read_timeout 3600s;   # heartbeat клиента — каждые 10 с, так что запас большой
        proxy_send_timeout 3600s;
        proxy_buffering off;
    }

    location = /health { proxy_pass http://127.0.0.1:3001; }

    # --- Фильмы на сервере (см. раздел «Фильмы на сервере») ---
    location /films/ {
        alias /srv/pushtowatch/films/;
        # Только по ссылке, подписанной сервером PushToWatch и ещё не истёкшей.
        secure_link $arg_s,$arg_e;
        secure_link_md5 "$secure_link_expires$uri ЗНАЧЕНИЕ_FILES_SECRET";
        if ($secure_link = "")  { return 403; }
        if ($secure_link = "0") { return 410; }

        types { video/mp4 mp4 m4v; video/quicktime mov; video/webm webm; }
        default_type application/octet-stream;
        sendfile on;
        tcp_nopush on;
        sendfile_max_chunk 1m;
        aio threads;             # чтение с диска не блокирует отдачу другим зрителям
        # Ровная полоса для всех: первые 30 МБ (старт и перемотка) — на полной скорости,
        # дальше не больше 5 МБ/с (~40 Мбит/с) на соединение. Это в 5–10 раз больше битрейта
        # фильма, так что запас копится, но один зритель не забирает весь канал.
        limit_rate_after 30m;
        limit_rate 5m;
        add_header Cache-Control "private, no-store" always;
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    }
}
```

> `add_header` внутри `location` отменяет заголовки уровня `server`, поэтому HSTS повторён в
> `location` с собственным `Cache-Control`.

```sh
sudo nginx -t && sudo systemctl reload nginx
```

**4. Проверка:**

```sh
curl -sI http://pushtowatch.online | grep -iE 'HTTP/|location'           # 301 → https://
curl -sI https://pushtowatch.online | grep -iE 'HTTP/|strict|alt-svc'     # 200, HSTS, alt-svc нет
curl -s https://pushtowatch.online/health                                 # {"ok":true,...}
openssl s_client -connect pushtowatch.online:443 -tls1_1 </dev/null       # должно падать
openssl s_client -connect pushtowatch.online:443 -tls1_3 </dev/null | grep -i protocol
sudo ss -ulpn | grep ':443' || echo "UDP/443 не слушается — QUIC выключен"
sudo ss -tlpn | grep 3001                                                  # только 127.0.0.1:3001
```

В браузере: DevTools → Network → колонка Protocol — `h2` (не `h3`); WS-подключение к
`wss://pushtowatch.online/ws` — **101 Switching Protocols**. Оценка TLS: ssllabs.com/ssltest (A/A+).

### Вариант Б: скрытый IP через Cloudflare Tunnel

Сервер не открывает входящих портов (кроме SSH): `cloudflared` сам подключается к Cloudflare.
nginx слушает только localhost, сертификаты не нужны (TLS на стороне Cloudflare).

`server/.env`: `HOST=127.0.0.1`, `TRUST_PROXY=cloudflare`.

`/etc/nginx/sites-available/pushtowatch` (+ симлинк в `sites-enabled`, `nginx -t && systemctl reload nginx`):

```nginx
server {
    listen 127.0.0.1:8080;
    server_name pushtowatch.online;
    access_log off;                          # без журнала IP и времени запросов
    error_log /var/log/nginx/error.log crit;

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

## Фильмы на сервере

Вместо Google Drive (у которого есть лимит скачиваний на файл) фильмы можно хранить на своём
сервере. nginx отдаёт их напрямую, с перемоткой, но только по ссылкам, которые подписывает сервер
PushToWatch для вошедших участников комнаты. Ссылка действует `FILES_LINK_TTL_H` часов (24 по
умолчанию) и открывает только свой файл.

**1. Папка** (вне папки сайта):

```sh
sudo mkdir -p /srv/pushtowatch/films
sudo chown pushtowatch:www-data /srv/pushtowatch/films
sudo chmod 2775 /srv/pushtowatch/films      # новые файлы получают группу www-data
sudo usermod -aG www-data $USER              # чтобы ваш SSH-пользователь мог загружать файлы (перелогиньтесь)
```

**2. Загрузка фильмов** — по SFTP (WinSCP, FileZilla) в `/srv/pushtowatch/films/` или:

```sh
scp film-01.mp4 user@сервер:/srv/pushtowatch/films/
```

Права: файлы должны читать nginx (`www-data`) и сервер (`pushtowatch`). Если что-то не видно в списке:
`sudo chown -R pushtowatch:www-data /srv/pushtowatch/films && sudo chmod -R g+rX /srv/pushtowatch/films`.

Имена файлов — только латиница, цифры, `.` `_` `-` и расширение `.mp4`/`.m4v`/`.mov`/`.webm`
(например `film-01.mp4`). Файлы с другими именами в списке не показываются. Сервер видит только
имя файла; название, которое видят участники, шифруется — можно называть файлы нейтрально.

**3. `server/.env`:**

```
FILES_DIR=/srv/pushtowatch/films
FILES_BASE_URL=https://pushtowatch.online/films/
FILES_SECRET=…                 # openssl rand -hex 32
FILES_LINK_TTL_H=24
```

**4. nginx:** блок `location /films/` из конфига варианта А, с тем же `FILES_SECRET` в
`secure_link_md5`. Модуль `secure_link` есть в стандартном nginx Ubuntu; проверить:
`nginx -V 2>&1 | grep -o with-http_secure_link_module`. После правки — две отдельные команды:

```sh
sudo nginx -t && sudo systemctl reload nginx
sudo -u pushtowatch -H pm2 restart pushtowatch
```

В логе сервера (`sudo -u pushtowatch -H pm2 logs pushtowatch --lines 20`) должна появиться строка
«Фильмы с сервера: …».

**5. Проверка:** создатель комнаты → «Выбрать фильм» → список «Фильмы на сервере». Открытие файла
без подписи (`https://pushtowatch.online/films/film-01.mp4`) должно давать 403.

> **С Cloudflare (вариант Б) так раздавать видео нельзя:** условия бесплатного Cloudflare запрещают
> отдавать через их CDN видео и крупные файлы (для этого у них платный Stream/R2), а тяжёлый трафик
> через туннель могут ограничить. Для фильмов с сервера используйте вариант А (напрямую через nginx).

Трафик: около 4–8 Мбит/с на каждого зрителя; для пары человек это немного, но проверьте лимиты
трафика у хостинга. Место на диске: 2–5 ГБ на фильм.

## Требования к видео

- MP4: видео H.264, звук AAC
- moov в начале файла: `ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4`
- Файл на Drive: доступ «Все, у кого есть ссылка»
