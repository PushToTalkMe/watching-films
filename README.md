# Watching Films

Совместный просмотр фильмов с Google Drive в приватной комнате с чатом.

- `server/` — uWebSockets.js, комнаты в памяти, синхронизация воспроизведения
- `app/` — клиент (Vite, обычный JS), позже будет упакован в .exe/.apk через Tauri
- `proto/room.proto` — протокол (protobuf), код генерируется в `shared/gen`
- `shared/` — сгенерированные типы и функции `encode*`/`decode*` для сервера и клиента

## Запуск

```sh
npm install
cp server/.env.example server/.env   # указать GOOGLE_API_KEY
npm run dev                          # сервер :3001 + клиент http://localhost:5173
```

С телефона в той же Wi-Fi-сети: `http://<IP-компьютера>:5173`.

После изменения `proto/room.proto`: `npm run proto`.

Тест сервера (при запущенном сервере): `npm run test -w server`.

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

```sh
npm run build:android
# APK: app/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

Подпись релиза — `app/src-tauri/gen/android/keystore.properties` (не в git), ключ лежит
в `%USERPROFILE%\.android-keys\watching-films.jks`. **Ключ и пароль нужно сохранить**:
без них нельзя выпустить обновление поверх установленного приложения.

Проверка с сервером на ПК в локальной сети (ws:// без TLS):

```powershell
$env:VITE_WS_URL = "ws://<IP-ПК>:3001/ws"
$env:ORG_GRADLE_PROJECT_wfAllowCleartext = "true"
npm run build:android
```

Порт 3001 должен быть открыт в брандмауэре Windows.

## Требования к видео

- MP4: видео H.264, звук AAC
- moov в начале файла: `ffmpeg -i in.mp4 -c copy -movflags +faststart out.mp4`
- Файл на Drive: доступ «Все, у кого есть ссылка»
