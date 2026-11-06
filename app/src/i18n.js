// UI localization: English (default), Русский, فارسی and العربية (both right-to-left).
// Static markup uses data-i18n / data-i18n-placeholder / data-i18n-aria / data-i18n-title;
// code uses t('key', { param }).

export const LANGUAGES = {
  en: { label: 'English', dir: 'ltr', locale: 'en-US' },
  ru: { label: 'Русский', dir: 'ltr', locale: 'ru-RU' },
  fa: { label: 'فارسی', dir: 'rtl', locale: 'fa-IR' },
  ar: { label: 'العربية', dir: 'rtl', locale: 'ar' },
};
const DEFAULT_LANG = 'en';
const STORAGE_KEY = 'lang';

const dict = {
  en: {
    'lang.label': 'Language',
    'common.back': 'Back',
    'common.continue': 'Continue',
    'common.close': 'Close',
    'common.cancel': 'Cancel',

    'connecting.title': 'Connecting to the server…',
    'connecting.sub': 'One moment',
    'connecting.retry': 'Server unavailable, retrying…',

    'password.title': 'Invite-only access',
    'password.sub': 'Enter the PushToWatch access password',
    'password.placeholder': 'Password',
    'password.haveInvite': 'I have an invite',

    'invite.title': 'Join by invite',
    'invite.sub': 'Paste the invite link or code you received',
    'invite.placeholder': 'Invite link or code',

    'name.title': 'What’s your name?',
    'name.sub': 'Room members will see it',
    'name.placeholder': 'e.g. Alex',

    'choice.greeting': 'Hi, {name}!',
    'choice.changeName': 'Change name',
    'choice.create': 'Create room',
    'choice.createSub': 'A new private room',
    'choice.join': 'Join',
    'choice.joinSub': 'With a code or link',
    'choice.resume': 'Back to the last room',

    'join.title': 'Join a room',
    'join.sub': 'Paste the room code or link',
    'join.placeholder': 'Room code',
    'join.submit': 'Join',

    'lobby.e2e': 'Messages are end-to-end encrypted',

    'room.label': 'Room',
    'room.copyCode': 'Copy room code',
    'room.invite': 'Invite',
    'room.chooseMovie': 'Choose movie',
    'room.leave': 'Leave room',
    'room.members': 'Members',
    'room.owner': 'room creator',
    'room.you': '(you)',

    'conn.online': 'Online',
    'conn.connecting': 'Connecting…',
    'conn.offline': 'Offline',
    'conn.offlineTitle': 'No connection, reconnecting…',

    'player.ownerTitle': 'No movie yet',
    'player.ownerSub': 'Paste a Google Drive file link',
    'player.guestTitle': 'Waiting for the movie',
    'player.guestSub': 'The room creator will start it soon',
    'player.unlock': 'Tap to join the playback',
    'player.loading': 'Loading',
    'player.seek': 'Seek',
    'player.play': 'Play',
    'player.pause': 'Pause',
    'player.mute': 'Mute',
    'player.unmute': 'Unmute',
    'player.volume': 'Volume',
    'player.chatToggle': 'Show or hide chat',
    'player.fullscreen': 'Fullscreen',
    'player.exitFullscreen': 'Exit fullscreen',
    'player.videoError': 'Couldn’t load the video. Check the file access and format (MP4, H.264).',

    'chat.title': 'Chat',
    'chat.count': '{n} in the room',
    'chat.placeholder': 'Write a message…',
    'chat.emoji': 'Emoji',
    'chat.send': 'Send',
    'chat.decryptFailed': '🔒 Couldn’t decrypt this message',
    'chat.unknown': 'Unknown',
    'chat.reactions': 'Reactions',
    'chat.reactWith': 'React {emoji}',
    'chat.moreReactions': 'More reactions',
    'chat.addReaction': 'Add reaction',
    'chat.react': 'React',

    'sys.joined': '{name} joined',
    'sys.youJoined': 'You joined',
    'sys.left': '{name} left',
    'sys.started': '{name} started a new movie',
    'sys.youStarted': 'You started a new movie',

    'source.title': 'Choose a movie',
    'source.label': 'Google Drive file link',
    'source.hint1': 'File access: “Anyone with the link”',
    'source.hint2': 'Format: MP4 (H.264 + AAC)',
    'source.hint3': 'A direct .mp4 link works too',
    'source.submit': 'Play for everyone',
    'source.empty': 'The link is empty',
    'source.invalid': 'This doesn’t look like a Google Drive link or a direct video link',
    'source.noApiKey': 'GOOGLE_API_KEY isn’t set on the server — Google Drive links are unavailable',
    'source.decryptFailed': 'Couldn’t decrypt the movie link',

    'inviteDlg.title': 'Invite to the room',
    'inviteDlg.sub': 'Send this link to one person. It works once and expires in 24 hours.',
    'inviteDlg.appNote': 'Ask them to paste it in the app under “I have an invite”.',
    'inviteDlg.creating': 'Creating a link…',
    'inviteDlg.copy': 'Copy link',
    'inviteDlg.share': 'Share',
    'inviteDlg.new': 'New link',
    'inviteDlg.copied': 'Invite link copied',
    'inviteDlg.shareText': 'Join me on PushToWatch',

    'toast.copiedCode': 'Room code copied',
    'toast.copiedLink': 'Room link copied',
    'toast.copyPrompt': 'Copy:',
    'toast.noConnection': 'No connection',

    'err.enterPassword': 'Enter the password',
    'err.noServer': 'No connection to the server',
    'err.enterName': 'Enter your name',
    'err.badCode': 'A room code is 38 characters — please check it',
    'err.badInvite': 'This doesn’t look like an invite',
    'err.cryptoUnavailable': 'Encryption is unavailable: open PushToWatch over HTTPS or in the app',
    'err.bad_room': 'Invalid room code',
    'err.bad_name': 'Invalid name',
    'err.auth_required': 'Access password required',
    'err.room_only': 'Your invite is valid for one room only',
    'err.bad_source': 'Invalid movie',
    'err.owner_only_source': 'Only the room creator can choose the movie',
    'err.owner_only_control': 'Only the room creator controls playback',
    'err.owner_only_invite': 'Only the room creator can invite',
    'err.wrong_password': 'Wrong password',
    'err.too_many_attempts': 'Too many attempts. Please wait a minute',
    'err.invite_invalid': 'This invite was already used or has expired',

    'emoji.recent': 'Recent',
    'emoji.smileys': 'Smileys',
    'emoji.gestures': 'Gestures',
    'emoji.hearts': 'Hearts',
    'emoji.movie': 'Movies & food',
    'emoji.misc': 'Other',
    'emoji.flags': 'Flags',

    'privacy.remember': 'Remember the last room on this device',
    'privacy.wipe': 'Erase data on this device',
    'privacy.wipeConfirm':
      'Erase the saved sign-in, name and rooms from this device? You will also lose control over rooms created on it.',
    'chat.clear': 'Clear chat history',
    'chat.clearConfirm': 'Delete all messages in this room for everyone?',
    'sys.historyCleared': 'The room creator cleared the chat history',
    'err.owner_only_clear': 'Only the room creator can clear the history',

    'ios.title': 'Full screen on iPhone',
    'ios.text':
      'Safari on iPhone doesn’t let websites go full screen. Add PushToWatch to your Home Screen: it will open without the browser bars, with the chat over the movie.',
    'ios.step1': 'Tap “Share” in the Safari toolbar',
    'ios.step2': 'Choose “Add to Home Screen”',
    'ios.note': 'The Home Screen app has its own storage, so you’ll sign in there once more.',
    'ios.native': 'Video full screen (no chat)',
    'ios.keep': 'Keep the chat',

    'source.serverFiles': 'Movies on the server',
    'source.noFiles': 'No movies on the server yet',
    'source.file_not_found': 'This movie file isn’t on the server anymore',
    'source.files_disabled': 'Movies on the server are turned off',
    'source.timeout': 'The server didn’t answer, try again',

    'sys.paused': '{name} paused',
    'sys.resumed': '{name} resumed',
  },

  ru: {
    'lang.label': 'Язык',
    'common.back': 'Назад',
    'common.continue': 'Продолжить',
    'common.close': 'Закрыть',
    'common.cancel': 'Отмена',

    'connecting.title': 'Подключение к серверу…',
    'connecting.sub': 'Секунду',
    'connecting.retry': 'Сервер недоступен, пробуем снова…',

    'password.title': 'Вход по приглашению',
    'password.sub': 'Введите пароль доступа к PushToWatch',
    'password.placeholder': 'Пароль',
    'password.haveInvite': 'У меня есть приглашение',

    'invite.title': 'Вход по приглашению',
    'invite.sub': 'Вставьте ссылку или код приглашения, которые вам прислали',
    'invite.placeholder': 'Ссылка или код приглашения',

    'name.title': 'Как вас зовут?',
    'name.sub': 'Имя увидят участники комнаты',
    'name.placeholder': 'Например, Алекс',

    'choice.greeting': 'Привет, {name}!',
    'choice.changeName': 'Сменить имя',
    'choice.create': 'Создать комнату',
    'choice.createSub': 'Новая приватная комната',
    'choice.join': 'Подключиться',
    'choice.joinSub': 'По коду или ссылке',
    'choice.resume': 'Вернуться в последнюю комнату',

    'join.title': 'Подключиться к комнате',
    'join.sub': 'Вставьте код комнаты или ссылку',
    'join.placeholder': 'Код комнаты',
    'join.submit': 'Войти',

    'lobby.e2e': 'Сообщения защищены сквозным шифрованием',

    'room.label': 'Комната',
    'room.copyCode': 'Скопировать код комнаты',
    'room.invite': 'Пригласить',
    'room.chooseMovie': 'Выбрать фильм',
    'room.leave': 'Выйти из комнаты',
    'room.members': 'Участники',
    'room.owner': 'создатель комнаты',
    'room.you': '(вы)',

    'conn.online': 'В сети',
    'conn.connecting': 'Подключение…',
    'conn.offline': 'Нет связи',
    'conn.offlineTitle': 'Нет связи, переподключение…',

    'player.ownerTitle': 'Фильм ещё не выбран',
    'player.ownerSub': 'Вставьте ссылку на файл Google Drive',
    'player.guestTitle': 'Ждём фильм',
    'player.guestSub': 'Создатель комнаты скоро включит фильм',
    'player.unlock': 'Нажмите, чтобы присоединиться к просмотру',
    'player.loading': 'Загрузка',
    'player.seek': 'Перемотка',
    'player.play': 'Пуск',
    'player.pause': 'Пауза',
    'player.mute': 'Выключить звук',
    'player.unmute': 'Включить звук',
    'player.volume': 'Громкость',
    'player.chatToggle': 'Показать или скрыть чат',
    'player.fullscreen': 'Полный экран',
    'player.exitFullscreen': 'Выйти из полноэкранного режима',
    'player.videoError': 'Не удалось загрузить видео. Проверьте доступ к файлу и формат (MP4, H.264).',

    'chat.title': 'Чат',
    'chat.count': '{n} в комнате',
    'chat.placeholder': 'Написать сообщение…',
    'chat.emoji': 'Эмодзи',
    'chat.send': 'Отправить',
    'chat.decryptFailed': '🔒 Не удалось расшифровать сообщение',
    'chat.unknown': 'Неизвестный',
    'chat.reactions': 'Реакции',
    'chat.reactWith': 'Реакция {emoji}',
    'chat.moreReactions': 'Другие реакции',
    'chat.addReaction': 'Добавить реакцию',
    'chat.react': 'Поставить реакцию',

    'sys.joined': '{name} зашёл в комнату',
    'sys.youJoined': 'Вы зашли в комнату',
    'sys.left': '{name} вышел',
    'sys.started': '{name} включил новый фильм',
    'sys.youStarted': 'Вы включили новый фильм',

    'source.title': 'Выбрать фильм',
    'source.label': 'Ссылка на файл Google Drive',
    'source.hint1': 'Доступ к файлу: «Все, у кого есть ссылка»',
    'source.hint2': 'Формат: MP4 (H.264 + AAC)',
    'source.hint3': 'Можно вставить и прямую ссылку на .mp4',
    'source.submit': 'Включить для всех',
    'source.empty': 'Пустая ссылка',
    'source.invalid': 'Не похоже на ссылку Google Drive или на прямую ссылку на видео',
    'source.noApiKey': 'На сервере не задан GOOGLE_API_KEY — ссылки Google Drive недоступны',
    'source.decryptFailed': 'Не удалось расшифровать ссылку на фильм',

    'inviteDlg.title': 'Пригласить в комнату',
    'inviteDlg.sub': 'Отправьте эту ссылку одному человеку. Она сработает один раз и истечёт через 24 часа.',
    'inviteDlg.appNote': 'Пусть вставит её в приложении: «У меня есть приглашение».',
    'inviteDlg.creating': 'Создаём ссылку…',
    'inviteDlg.copy': 'Скопировать ссылку',
    'inviteDlg.share': 'Поделиться',
    'inviteDlg.new': 'Новая ссылка',
    'inviteDlg.copied': 'Ссылка-приглашение скопирована',
    'inviteDlg.shareText': 'Присоединяйся к просмотру в PushToWatch',

    'toast.copiedCode': 'Код комнаты скопирован',
    'toast.copiedLink': 'Ссылка на комнату скопирована',
    'toast.copyPrompt': 'Скопируйте:',
    'toast.noConnection': 'Нет соединения',

    'err.enterPassword': 'Введите пароль',
    'err.noServer': 'Нет соединения с сервером',
    'err.enterName': 'Введите имя',
    'err.badCode': 'Код комнаты — 38 символов, проверьте ещё раз',
    'err.badInvite': 'Не похоже на приглашение',
    'err.cryptoUnavailable': 'Шифрование недоступно: откройте PushToWatch по HTTPS или в приложении',
    'err.bad_room': 'Некорректный код комнаты',
    'err.bad_name': 'Некорректное имя',
    'err.auth_required': 'Нужен пароль доступа',
    'err.room_only': 'Ваше приглашение действует только для одной комнаты',
    'err.bad_source': 'Некорректный фильм',
    'err.owner_only_source': 'Выбирать фильм может только создатель комнаты',
    'err.owner_only_control': 'Управлять просмотром может только создатель комнаты',
    'err.owner_only_invite': 'Приглашать может только создатель комнаты',
    'err.wrong_password': 'Неверный пароль',
    'err.too_many_attempts': 'Слишком много попыток. Подождите минуту',
    'err.invite_invalid': 'Это приглашение уже использовано или истекло',

    'emoji.recent': 'Недавние',
    'emoji.smileys': 'Смайлы',
    'emoji.gestures': 'Жесты',
    'emoji.hearts': 'Сердца',
    'emoji.movie': 'Кино и еда',
    'emoji.misc': 'Разное',
    'emoji.flags': 'Флаги',

    'privacy.remember': 'Запоминать последнюю комнату на этом устройстве',
    'privacy.wipe': 'Стереть данные на этом устройстве',
    'privacy.wipeConfirm':
      'Стереть с этого устройства сохранённый вход, имя и комнаты? Управление комнатами, созданными на нём, тоже будет потеряно.',
    'chat.clear': 'Очистить историю чата',
    'chat.clearConfirm': 'Удалить все сообщения в комнате у всех участников?',
    'sys.historyCleared': 'Создатель комнаты очистил историю чата',
    'err.owner_only_clear': 'Очищать историю может только создатель комнаты',

    'ios.title': 'Весь экран на iPhone',
    'ios.text':
      'Safari на iPhone не даёт сайтам разворачиваться на весь экран. Добавьте PushToWatch на экран «Домой»: он будет открываться без панелей браузера, с чатом поверх фильма.',
    'ios.step1': 'Нажмите «Поделиться» на панели Safari',
    'ios.step2': 'Выберите «На экран „Домой“»',
    'ios.note': 'У приложения на экране «Домой» своё хранилище, поэтому войти там придётся ещё раз.',
    'ios.native': 'Видео на весь экран (без чата)',
    'ios.keep': 'Оставить с чатом',

    'source.serverFiles': 'Фильмы на сервере',
    'source.noFiles': 'На сервере пока нет фильмов',
    'source.file_not_found': 'Этого файла больше нет на сервере',
    'source.files_disabled': 'Фильмы на сервере выключены',
    'source.timeout': 'Сервер не ответил, попробуйте ещё раз',

    'sys.paused': '{name} поставил(а) на паузу',
    'sys.resumed': '{name} продолжил(а) просмотр',
  },

  fa: {
    'lang.label': 'زبان',
    'common.back': 'بازگشت',
    'common.continue': 'ادامه',
    'common.close': 'بستن',
    'common.cancel': 'انصراف',

    'connecting.title': 'در حال اتصال به سرور…',
    'connecting.sub': 'لحظه‌ای صبر کنید',
    'connecting.retry': 'سرور در دسترس نیست، دوباره تلاش می‌کنیم…',

    'password.title': 'ورود فقط با دعوت',
    'password.sub': 'رمز دسترسی PushToWatch را وارد کنید',
    'password.placeholder': 'رمز عبور',
    'password.haveInvite': 'دعوت‌نامه دارم',

    'invite.title': 'ورود با دعوت‌نامه',
    'invite.sub': 'لینک یا کد دعوتی را که دریافت کرده‌اید وارد کنید',
    'invite.placeholder': 'لینک یا کد دعوت',

    'name.title': 'اسم شما چیست؟',
    'name.sub': 'اعضای اتاق این نام را می‌بینند',
    'name.placeholder': 'مثلاً علی',

    'choice.greeting': 'سلام، {name}!',
    'choice.changeName': 'تغییر نام',
    'choice.create': 'ساخت اتاق',
    'choice.createSub': 'یک اتاق خصوصی جدید',
    'choice.join': 'پیوستن',
    'choice.joinSub': 'با کد یا لینک',
    'choice.resume': 'بازگشت به آخرین اتاق',

    'join.title': 'پیوستن به اتاق',
    'join.sub': 'کد اتاق یا لینک را وارد کنید',
    'join.placeholder': 'کد اتاق',
    'join.submit': 'ورود',

    'lobby.e2e': 'پیام‌ها با رمزنگاری سرتاسری محافظت می‌شوند',

    'room.label': 'اتاق',
    'room.copyCode': 'کپی کد اتاق',
    'room.invite': 'دعوت',
    'room.chooseMovie': 'انتخاب فیلم',
    'room.leave': 'خروج از اتاق',
    'room.members': 'اعضا',
    'room.owner': 'سازندهٔ اتاق',
    'room.you': '(شما)',

    'conn.online': 'آنلاین',
    'conn.connecting': 'در حال اتصال…',
    'conn.offline': 'آفلاین',
    'conn.offlineTitle': 'اتصال قطع است، در حال اتصال دوباره…',

    'player.ownerTitle': 'هنوز فیلمی انتخاب نشده',
    'player.ownerSub': 'لینک فایل گوگل درایو را وارد کنید',
    'player.guestTitle': 'منتظر فیلم',
    'player.guestSub': 'سازندهٔ اتاق به‌زودی فیلم را پخش می‌کند',
    'player.unlock': 'برای همراهی با پخش ضربه بزنید',
    'player.loading': 'در حال بارگذاری',
    'player.seek': 'جابه‌جایی',
    'player.play': 'پخش',
    'player.pause': 'توقف',
    'player.mute': 'بی‌صدا کردن',
    'player.unmute': 'فعال کردن صدا',
    'player.volume': 'میزان صدا',
    'player.chatToggle': 'نمایش یا پنهان کردن گفتگو',
    'player.fullscreen': 'تمام‌صفحه',
    'player.exitFullscreen': 'خروج از تمام‌صفحه',
    'player.videoError': 'بارگذاری ویدیو ممکن نشد. دسترسی فایل و فرمت (MP4، H.264) را بررسی کنید.',

    'chat.title': 'گفتگو',
    'chat.count': '{n} نفر در اتاق',
    'chat.placeholder': 'پیامی بنویسید…',
    'chat.emoji': 'ایموجی',
    'chat.send': 'ارسال',
    'chat.decryptFailed': '🔒 رمزگشایی این پیام ممکن نشد',
    'chat.unknown': 'ناشناس',
    'chat.reactions': 'واکنش‌ها',
    'chat.reactWith': 'واکنش {emoji}',
    'chat.moreReactions': 'واکنش‌های بیشتر',
    'chat.addReaction': 'افزودن واکنش',
    'chat.react': 'واکنش نشان دادن',

    'sys.joined': '{name} وارد اتاق شد',
    'sys.youJoined': 'شما وارد اتاق شدید',
    'sys.left': '{name} از اتاق خارج شد',
    'sys.started': '{name} فیلم جدیدی پخش کرد',
    'sys.youStarted': 'شما فیلم جدیدی پخش کردید',

    'source.title': 'انتخاب فیلم',
    'source.label': 'لینک فایل گوگل درایو',
    'source.hint1': 'دسترسی فایل: «هر کسی که لینک را دارد»',
    'source.hint2': 'فرمت: MP4 (H.264 + AAC)',
    'source.hint3': 'لینک مستقیم فایل ‎.mp4 هم قابل استفاده است',
    'source.submit': 'پخش برای همه',
    'source.empty': 'لینک خالی است',
    'source.invalid': 'این شبیه لینک گوگل درایو یا لینک مستقیم ویدیو نیست',
    'source.noApiKey': 'GOOGLE_API_KEY روی سرور تنظیم نشده است؛ لینک‌های گوگل درایو در دسترس نیستند',
    'source.decryptFailed': 'رمزگشایی لینک فیلم ممکن نشد',

    'inviteDlg.title': 'دعوت به اتاق',
    'inviteDlg.sub': 'این لینک را برای یک نفر بفرستید. فقط یک بار کار می‌کند و پس از ۲۴ ساعت منقضی می‌شود.',
    'inviteDlg.appNote': 'از او بخواهید آن را در برنامه، در بخش «دعوت‌نامه دارم» وارد کند.',
    'inviteDlg.creating': 'در حال ساخت لینک…',
    'inviteDlg.copy': 'کپی لینک',
    'inviteDlg.share': 'اشتراک‌گذاری',
    'inviteDlg.new': 'لینک جدید',
    'inviteDlg.copied': 'لینک دعوت کپی شد',
    'inviteDlg.shareText': 'در PushToWatch به تماشای فیلم بپیوند',

    'toast.copiedCode': 'کد اتاق کپی شد',
    'toast.copiedLink': 'لینک اتاق کپی شد',
    'toast.copyPrompt': 'کپی کنید:',
    'toast.noConnection': 'اتصال برقرار نیست',

    'err.enterPassword': 'رمز عبور را وارد کنید',
    'err.noServer': 'اتصال به سرور برقرار نیست',
    'err.enterName': 'نام خود را وارد کنید',
    'err.badCode': 'کد اتاق ۳۸ نویسه است؛ لطفاً دوباره بررسی کنید',
    'err.badInvite': 'این شبیه دعوت‌نامه نیست',
    'err.cryptoUnavailable': 'رمزنگاری در دسترس نیست: PushToWatch را با HTTPS یا در برنامه باز کنید',
    'err.bad_room': 'کد اتاق نامعتبر است',
    'err.bad_name': 'نام نامعتبر است',
    'err.auth_required': 'رمز دسترسی لازم است',
    'err.room_only': 'دعوت‌نامهٔ شما فقط برای یک اتاق معتبر است',
    'err.bad_source': 'فیلم نامعتبر است',
    'err.owner_only_source': 'فقط سازندهٔ اتاق می‌تواند فیلم را انتخاب کند',
    'err.owner_only_control': 'فقط سازندهٔ اتاق پخش را کنترل می‌کند',
    'err.owner_only_invite': 'فقط سازندهٔ اتاق می‌تواند دعوت کند',
    'err.wrong_password': 'رمز عبور اشتباه است',
    'err.too_many_attempts': 'تلاش‌های زیادی انجام شد. لطفاً یک دقیقه صبر کنید',
    'err.invite_invalid': 'این دعوت‌نامه قبلاً استفاده شده یا منقضی شده است',

    'emoji.recent': 'اخیر',
    'emoji.smileys': 'شکلک‌ها',
    'emoji.gestures': 'حرکات دست',
    'emoji.hearts': 'قلب‌ها',
    'emoji.movie': 'فیلم و خوراکی',
    'emoji.misc': 'متفرقه',
    'emoji.flags': 'پرچم‌ها',

    'privacy.remember': 'آخرین اتاق را در این دستگاه به خاطر بسپار',
    'privacy.wipe': 'پاک کردن داده‌ها از این دستگاه',
    'privacy.wipeConfirm':
      'ورود ذخیره‌شده، نام و اتاق‌ها از این دستگاه پاک شوند؟ کنترل اتاق‌هایی که در این دستگاه ساخته شده‌اند هم از دست می‌رود.',
    'chat.clear': 'پاک کردن تاریخچهٔ گفتگو',
    'chat.clearConfirm': 'همهٔ پیام‌های این اتاق برای همه حذف شود؟',
    'sys.historyCleared': 'سازندهٔ اتاق تاریخچهٔ گفتگو را پاک کرد',
    'err.owner_only_clear': 'فقط سازندهٔ اتاق می‌تواند تاریخچه را پاک کند',

    'ios.title': 'تمام‌صفحه در آیفون',
    'ios.text':
      'سافاری در آیفون اجازه نمی‌دهد وب‌سایت‌ها تمام‌صفحه شوند. PushToWatch را به صفحهٔ اصلی اضافه کنید تا بدون نوارهای مرورگر و با گفتگو روی فیلم باز شود.',
    'ios.step1': 'در نوار سافاری روی «اشتراک‌گذاری» بزنید',
    'ios.step2': '«افزودن به صفحهٔ اصلی» را انتخاب کنید',
    'ios.note': 'برنامهٔ صفحهٔ اصلی حافظهٔ جداگانه دارد، پس باید یک بار دیگر آنجا وارد شوید.',
    'ios.native': 'ویدیو تمام‌صفحه (بدون گفتگو)',
    'ios.keep': 'با گفتگو بماند',

    'source.serverFiles': 'فیلم‌های روی سرور',
    'source.noFiles': 'هنوز فیلمی روی سرور نیست',
    'source.file_not_found': 'این فایل دیگر روی سرور نیست',
    'source.files_disabled': 'فیلم‌های روی سرور غیرفعال است',
    'source.timeout': 'سرور پاسخ نداد، دوباره تلاش کنید',

    'sys.paused': '{name} پخش را متوقف کرد',
    'sys.resumed': '{name} پخش را ادامه داد',
  },

  ar: {
    'lang.label': 'اللغة',
    'common.back': 'رجوع',
    'common.continue': 'متابعة',
    'common.close': 'إغلاق',
    'common.cancel': 'إلغاء',

    'connecting.title': 'جارٍ الاتصال بالخادم…',
    'connecting.sub': 'لحظة من فضلك',
    'connecting.retry': 'الخادم غير متاح، تتم إعادة المحاولة…',

    'password.title': 'الدخول بالدعوة فقط',
    'password.sub': 'أدخل كلمة مرور الدخول إلى PushToWatch',
    'password.placeholder': 'كلمة المرور',
    'password.haveInvite': 'لديّ دعوة',

    'invite.title': 'الانضمام بدعوة',
    'invite.sub': 'الصق رابط الدعوة أو رمزها الذي وصلك',
    'invite.placeholder': 'رابط الدعوة أو رمزها',

    'name.title': 'ما اسمك؟',
    'name.sub': 'سيراه أعضاء الغرفة',
    'name.placeholder': 'مثلًا: أحمد',

    'choice.greeting': 'مرحبًا، {name}!',
    'choice.changeName': 'تغيير الاسم',
    'choice.create': 'إنشاء غرفة',
    'choice.createSub': 'غرفة خاصة جديدة',
    'choice.join': 'انضمام',
    'choice.joinSub': 'برمز أو رابط',
    'choice.resume': 'العودة إلى آخر غرفة',

    'join.title': 'الانضمام إلى غرفة',
    'join.sub': 'الصق رمز الغرفة أو رابطها',
    'join.placeholder': 'رمز الغرفة',
    'join.submit': 'دخول',

    'lobby.e2e': 'الرسائل محمية بتشفير تام بين الطرفين',

    'room.label': 'الغرفة',
    'room.copyCode': 'نسخ رمز الغرفة',
    'room.invite': 'دعوة',
    'room.chooseMovie': 'اختيار فيلم',
    'room.leave': 'مغادرة الغرفة',
    'room.members': 'الأعضاء',
    'room.owner': 'منشئ الغرفة',
    'room.you': '(أنت)',

    'conn.online': 'متصل',
    'conn.connecting': 'جارٍ الاتصال…',
    'conn.offline': 'غير متصل',
    'conn.offlineTitle': 'لا يوجد اتصال، جارٍ إعادة الاتصال…',

    'player.ownerTitle': 'لم يتم اختيار فيلم بعد',
    'player.ownerSub': 'الصق رابط ملف من Google Drive',
    'player.guestTitle': 'في انتظار الفيلم',
    'player.guestSub': 'سيشغّل منشئ الغرفة الفيلم قريبًا',
    'player.unlock': 'اضغط للانضمام إلى المشاهدة',
    'player.loading': 'جارٍ التحميل',
    'player.seek': 'التقديم والترجيع',
    'player.play': 'تشغيل',
    'player.pause': 'إيقاف مؤقت',
    'player.mute': 'كتم الصوت',
    'player.unmute': 'تشغيل الصوت',
    'player.volume': 'مستوى الصوت',
    'player.chatToggle': 'إظهار الدردشة أو إخفاؤها',
    'player.fullscreen': 'ملء الشاشة',
    'player.exitFullscreen': 'الخروج من ملء الشاشة',
    'player.videoError': 'تعذّر تحميل الفيديو. تحقّق من صلاحية الوصول إلى الملف ومن صيغته (MP4، H.264).',

    'chat.title': 'الدردشة',
    'chat.count': 'في الغرفة: {n}',
    'chat.placeholder': 'اكتب رسالة…',
    'chat.emoji': 'الرموز التعبيرية',
    'chat.send': 'إرسال',
    'chat.decryptFailed': '🔒 تعذّر فك تشفير هذه الرسالة',
    'chat.unknown': 'مجهول',
    'chat.reactions': 'التفاعلات',
    'chat.reactWith': 'تفاعل بـ {emoji}',
    'chat.moreReactions': 'المزيد من التفاعلات',
    'chat.addReaction': 'إضافة تفاعل',
    'chat.react': 'تفاعل',

    'sys.joined': 'انضم {name}',
    'sys.youJoined': 'انضممت إلى الغرفة',
    'sys.left': 'غادر {name}',
    'sys.started': 'شغّل {name} فيلمًا جديدًا',
    'sys.youStarted': 'شغّلت فيلمًا جديدًا',

    'source.title': 'اختيار فيلم',
    'source.label': 'رابط ملف Google Drive',
    'source.hint1': 'صلاحية الوصول إلى الملف: «أي شخص لديه الرابط»',
    'source.hint2': 'الصيغة: MP4 ‏(H.264 + AAC)',
    'source.hint3': 'يمكن أيضًا استخدام رابط مباشر لملف ‎.mp4',
    'source.submit': 'تشغيل للجميع',
    'source.empty': 'الرابط فارغ',
    'source.invalid': 'لا يبدو هذا رابط Google Drive ولا رابطًا مباشرًا لفيديو',
    'source.noApiKey': 'لم يتم ضبط GOOGLE_API_KEY على الخادم، لذا روابط Google Drive غير متاحة',
    'source.decryptFailed': 'تعذّر فك تشفير رابط الفيلم',

    'inviteDlg.title': 'دعوة إلى الغرفة',
    'inviteDlg.sub': 'أرسل هذا الرابط إلى شخص واحد. يعمل مرة واحدة فقط وتنتهي صلاحيته بعد 24 ساعة.',
    'inviteDlg.appNote': 'اطلب منه لصقه في التطبيق ضمن «لديّ دعوة».',
    'inviteDlg.creating': 'جارٍ إنشاء الرابط…',
    'inviteDlg.copy': 'نسخ الرابط',
    'inviteDlg.share': 'مشاركة',
    'inviteDlg.new': 'رابط جديد',
    'inviteDlg.copied': 'تم نسخ رابط الدعوة',
    'inviteDlg.shareText': 'انضم إليّ في PushToWatch',

    'toast.copiedCode': 'تم نسخ رمز الغرفة',
    'toast.copiedLink': 'تم نسخ رابط الغرفة',
    'toast.copyPrompt': 'انسخ:',
    'toast.noConnection': 'لا يوجد اتصال',

    'err.enterPassword': 'أدخل كلمة المرور',
    'err.noServer': 'لا يوجد اتصال بالخادم',
    'err.enterName': 'أدخل اسمك',
    'err.badCode': 'رمز الغرفة مكوّن من 38 حرفًا، يُرجى التحقق منه',
    'err.badInvite': 'لا يبدو هذا دعوة',
    'err.cryptoUnavailable': 'التشفير غير متاح: افتح PushToWatch عبر HTTPS أو من التطبيق',
    'err.bad_room': 'رمز الغرفة غير صالح',
    'err.bad_name': 'الاسم غير صالح',
    'err.auth_required': 'كلمة مرور الدخول مطلوبة',
    'err.room_only': 'دعوتك صالحة لغرفة واحدة فقط',
    'err.bad_source': 'الفيلم غير صالح',
    'err.owner_only_source': 'منشئ الغرفة فقط يمكنه اختيار الفيلم',
    'err.owner_only_control': 'منشئ الغرفة فقط يتحكم في التشغيل',
    'err.owner_only_invite': 'منشئ الغرفة فقط يمكنه إرسال الدعوات',
    'err.wrong_password': 'كلمة المرور غير صحيحة',
    'err.too_many_attempts': 'محاولات كثيرة جدًا. يُرجى الانتظار دقيقة',
    'err.invite_invalid': 'هذه الدعوة استُخدمت من قبل أو انتهت صلاحيتها',

    'emoji.recent': 'الأخيرة',
    'emoji.smileys': 'الوجوه',
    'emoji.gestures': 'الإيماءات',
    'emoji.hearts': 'القلوب',
    'emoji.movie': 'أفلام وطعام',
    'emoji.misc': 'متنوعة',
    'emoji.flags': 'الأعلام',

    'privacy.remember': 'تذكّر آخر غرفة على هذا الجهاز',
    'privacy.wipe': 'مسح البيانات من هذا الجهاز',
    'privacy.wipeConfirm':
      'هل تريد مسح تسجيل الدخول المحفوظ والاسم والغرف من هذا الجهاز؟ ستفقد أيضًا التحكم في الغرف التي أُنشئت عليه.',
    'chat.clear': 'مسح سجل الدردشة',
    'chat.clearConfirm': 'حذف جميع رسائل هذه الغرفة لدى الجميع؟',
    'sys.historyCleared': 'مسح منشئ الغرفة سجل الدردشة',
    'err.owner_only_clear': 'منشئ الغرفة فقط يمكنه مسح السجل',

    'ios.title': 'ملء الشاشة على iPhone',
    'ios.text':
      'لا يسمح Safari على iPhone للمواقع بالعرض على كامل الشاشة. أضِف PushToWatch إلى الشاشة الرئيسية ليفتح دون أشرطة المتصفح، مع الدردشة فوق الفيلم.',
    'ios.step1': 'اضغط «مشاركة» في شريط Safari',
    'ios.step2': 'اختر «إضافة إلى الشاشة الرئيسية»',
    'ios.note': 'لتطبيق الشاشة الرئيسية تخزين منفصل، لذا ستحتاج إلى تسجيل الدخول فيه مرة أخرى.',
    'ios.native': 'الفيديو على كامل الشاشة (بدون دردشة)',
    'ios.keep': 'الإبقاء على الدردشة',

    'source.serverFiles': 'أفلام على الخادم',
    'source.noFiles': 'لا توجد أفلام على الخادم بعد',
    'source.file_not_found': 'لم يعد هذا الملف موجودًا على الخادم',
    'source.files_disabled': 'الأفلام على الخادم معطّلة',
    'source.timeout': 'لم يستجب الخادم، حاول مرة أخرى',

    'sys.paused': 'أوقف {name} التشغيل مؤقتًا',
    'sys.resumed': 'استأنف {name} التشغيل',
  },
};

function readStored() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v in LANGUAGES ? v : null;
  } catch {
    return null;
  }
}

let lang = readStored() || DEFAULT_LANG;
const listeners = new Set();

export const getLang = () => lang;
export const getLocale = () => LANGUAGES[lang].locale;

/** t('chat.count', { n: 3 }) → "3 in the room" */
export function t(key, params) {
  let s = dict[lang][key] ?? dict.en[key] ?? key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

/** Translates static markup marked with data-i18n* attributes. */
export function applyI18n(root = document) {
  const html = document.documentElement;
  html.lang = lang;
  html.dir = LANGUAGES[lang].dir;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) el.placeholder = t(el.dataset.i18nPlaceholder);
  for (const el of root.querySelectorAll('[data-i18n-aria]')) el.setAttribute('aria-label', t(el.dataset.i18nAria));
  for (const el of root.querySelectorAll('[data-i18n-title]')) el.title = t(el.dataset.i18nTitle);
}

export function setLang(next) {
  if (!(next in LANGUAGES) || next === lang) return;
  lang = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {}
  applyI18n();
  for (const fn of listeners) fn(lang);
}

export function onLangChange(fn) {
  listeners.add(fn);
}
