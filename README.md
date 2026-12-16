# Sightline

Sightline — экспериментальный браузер на Electron для Windows и Linux. Он помогает управлять разрешениями, прокси и отдельными инструментами работы со страницами.

Sightline не гарантирует анонимность, защиту от вредоносных файлов или уязвимостей браузерного движка. Для повышенной анонимности рассмотрите Tor Browser.

## Возможности

- Вкладки, стартовая страница, палитра команд (`Ctrl+K`), поиск по странице и восстановление недавно закрытой вкладки.
- Просмотр доменов, к которым обращается текущая страница.
- Настройка прокси и перехват/редактирование выбранных HTTP(S)-запросов.
- Разрешения сайтов по умолчанию заблокированы. Для каждого сайта можно отдельно выбрать «Спрашивать», «Разрешить» или «Запретить».
- Настройки отпечатка браузера и режим демонстрации с ограничениями, зависящими от ОС.
- Закладки, история, загрузки, мини-плеер и пользовательские правки HTML-страниц.
- Отдельная страница расширений: установка по ссылке или ID Chrome Web Store, прямая HTTPS-загрузка, сохранение CRX/ZIP на диск, локальные файлы и распакованные папки. На страницах магазина есть кнопка установки в Sightline.
- Обычный ПКМ открывает меню браузера, если сайт его не перехватил; повторный ПКМ принудительно вызывает меню Sightline, даже если страница блокирует стандартное событие.
- Чёрная тема интерфейса, плавный цветовой переход от страницы к панели вкладок и переключаемые монохромные / цветные favicon (включая SVG).
- Уведомления сайта по умолчанию запрещены; после явного разрешения могут показываться системой. Доступность звука и баннеров зависит от ОС.
- В установленной Windows-версии можно проверять GitHub Releases и вручную скачивать и устанавливать обновления.

Это прототип. Возможности Electron и операционной системы имеют ограничения; проверяйте конфигурацию прокси, разрешения и поведение защиты перед использованием.

## Запуск из исходников

Нужны Node.js 18 или новее и npm:

```powershell
npm install
npm start
```

Для запуска на Windows без наследования системного прокси:

```powershell
.\node_modules\electron\dist\electron.exe . --no-proxy-server
```

## Тесты

```powershell
npm test
```

Для ручной проверки уведомлений запустите в отдельном окне PowerShell:

```powershell
npm run notifications:test
```

Откройте `http://127.0.0.1:4173` в Sightline. Страница проверяет обычные уведомления и показ из service worker; реальный Web Push требует подписки и сервера отправки.

## Сборка Windows EXE

```powershell
npm.cmd ci
npm.cmd run dist:win -- --publish never
```

Установщик и метаданные сборки появятся в `dist/`. В PowerShell можно использовать `.\build-release.ps1`. Если Windows блокирует создание символических ссылок для инструмента сборки, включите Developer Mode или выполните `.\build-release.ps1 -SkipExecutableMetadata`; в этом режиме EXE может не получить значок и метаданные приложения.

## Публикация обновления

Автообновления настроены на публичный GitHub-репозиторий [`boober4uk/sightline`](https://github.com/boober4uk/sightline). Обычный `git push` отправляет исходный код, но **не** публикует установщик и не создаёт обновление для установленных копий.

Чтобы выпустить новую версию:

1. Увеличьте `version` в `package.json` и обновите `release-notes.md`.
2. Отправьте исходники в GitHub:

   ```powershell
   git add .
   git commit -m "описание изменений"
   git push origin main
   ```

3. Установите [GitHub CLI](https://cli.github.com/) и войдите в аккаунт, которому разрешена публикация релизов:

   ```powershell
   gh auth login
   $env:GH_TOKEN = (gh auth token)
   ```

4. Соберите и опубликуйте релиз:

   ```powershell
   .\build-release.ps1 -Publish
   ```

   Если нужен обход ограничения Windows на символические ссылки:

   ```powershell
   .\build-release.ps1 -Publish -SkipExecutableMetadata
   ```

Скрипт загружает установщик, `latest.yml` и `.blockmap` в GitHub Release. Секретный токен не добавляйте в исходники и не отправляйте в коммиты. Первая сборка с GitHub-провайдером должна быть установлена вручную; следующие версии установленное приложение сможет предложить в окне обновления. Проверка обновлений работает только в установленной версии Windows-приложения.

## Данные и конфиденциальность

Cookies, разрешения сайтов, настройки и сохранённые вкладки хранятся локально в каталоге данных Electron (`userData`), а не в Git-репозитории. `.gitignore` исключает `node_modules`, сборки, локальные данные профиля и файлы `.env`. Перед коммитом всё равно проверяйте `git status` и содержимое staged-файлов: `.gitignore` не удаляет то, что уже было закоммичено или добавлено принудительно.

Sightline не синхронизирует профиль между устройствами. Обновляющий токен GitHub нужен только для публикации релиза; пользователям он не требуется.

## Структура

- `main.js` — окно, вкладки, меню и координация приложения.
- `preload.js`, `pagePreload.js` — ограниченные мосты между интерфейсом и Electron.
- `permissions.js`, `proxy.js`, `intercept.js` — разрешения, прокси и перехват запросов.
- `store.js`, `tab-session.js`, `library.js` — настройки и локальные данные браузера.
- `ui/` — интерфейс и панели.
- `test/` — автоматические тесты.
#\0 \0s\0i\0g\0h\0t\0l\0i\0n\0e\0
\0
\0

## Google / Gmail integration (0.4.0)

Sightline can display an embedded mail workspace using the Gmail API. Google sign-in is performed in the system browser with OAuth 2.0 Authorization Code + PKCE and a loopback callback. Sightline does not read or copy Google browser cookies. Refresh and access tokens are encrypted with Electron `safeStorage` before being saved.

### Configure Google OAuth

1. Create a project in [Google Cloud Console](https://console.cloud.google.com/).
2. Enable the Gmail API for that project.
3. Configure the OAuth consent screen. While testing an External app, add the Google account as a test user.
4. Create an OAuth client with application type **Desktop app**.
5. Copy the OAuth Client ID (the Client Secret is not used) into Sightline → Settings → Google and Gmail.
6. Click **Войти через Google**. The system browser opens for consent; after approval the local loopback callback returns to Sightline.

Scopes requested: `openid`, `email`, `profile`, `gmail.readonly`, and `gmail.send`. The built-in Gmail page currently supports listing Inbox messages, reading message text, and sending new messages. It does not modify labels, delete mail, or download attachments. Google may require OAuth app verification before broad public distribution because Gmail scopes are sensitive/restricted.


## Chrome profile for Google OAuth

In Settings > Google and Gmail, select the Chrome profile where the target Google account is already signed in. Sightline opens the OAuth consent flow in that profile and supplies `login_hint` when Chrome exposes the account email in its Local State file. After consent, Gmail opens inside Sightline through the Gmail API. Chrome cookies and passwords are not copied. This does not bypass Google Family Link or other account-level restrictions.


## Расширения: версия 0.4.3

В меню расширений можно открыть оригинальное окно расширения, боковую панель (если она доступна), закрепить иконку и перейти к управлению. В центре расширений, в разделе «Подробнее», отображаются диагностические сообщения, состояние service worker и дополнительные разрешения текущей сессии.

Electron обновлён до 44.10.1. Установленные Chrome-расширения поддерживаются лишь частично; предупреждения движка об отсутствующих разрешениях могут оставаться. Для объявленных в manifest API добавлен ограниченный слой совместимости: cookies (обычные cookies разрешённых сайтов, **без HttpOnly**), browsingData (только указанные origins и поддержанные типы хранилищ), proxy (direct/system/singleProxy, без PAC), sidePanel (локальная HTML-панель, открывается пользователем). Разрешения не переносятся между профилями; после обновления расширения требуется новое подтверждение. Это не полная реализация Chrome API.

Проверки: `npm test` и `npm run test:extensions:integration`. Интеграционный тест использует искусственные данные и отдельные временные профили.
