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
