# Sightline 0.3.8

- Fixed extension action popups not opening from the extensions menu when extensions are loaded into isolated profile sessions.
- Popup availability is now detected from the extension manifest, independently of the default Chromium session.
- Extension popup URLs now use the runtime extension ID returned by Chromium for the active profile session.
- Action popups now use the exact active profile Session object and wait until extensions are loaded before opening.
- Added focus hand-off grace period and diagnostics for failed popup navigation.


# Sightline 0.4.0

- Added Google OAuth 2.0 desktop authorization using Authorization Code + PKCE and a loopback callback.
- Added encrypted token storage via Electron safeStorage and token refresh / revoke handling.
- Added a built-in Gmail workspace using Gmail API: inbox list, message reading, and sending.
- Added Google and Gmail settings with OAuth Client ID configuration and connection controls.
- Added a Gmail toolbar shortcut.
- No Google password or browser cookies are collected or copied.


# Sightline 0.4.1

- Добавлен выбор существующего профиля Chrome для Google OAuth.
- Sightline читает список профилей Chrome из Local State и отмечает последний использованный.
- OAuth открывается в выбранном профиле, чтобы повторно использовать уже активный вход Google.
- Для выбранного профиля передаётся login_hint, если Chrome сообщает адрес аккаунта.
- Cookies и пароли не копируются; Gmail после авторизации работает внутри Sightline через Gmail API.


# Sightline 0.4.2

- Исправлен Google OAuth redirect URI для Desktop app: используется `http://127.0.0.1:<port>` без дополнительного пути `/oauth2callback`.
- Callback listener принимает ответ Google на корневом пути loopback-сервера.
- В настройках добавлено пояснение: нужен OAuth Client ID типа Desktop app; Web application client и вручную заданный redirect URI не подходят для этого динамического loopback-потока.
- Добавлены тесты формата и валидации loopback redirect URI.
