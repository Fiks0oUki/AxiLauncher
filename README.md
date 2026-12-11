⚠️ IMPORTANT NOTICE
1. AI-Assisted Development:
Please be aware that the code for this launcher was written with the help of Artificial Intelligence (AI).

2. Ely.by Authorization Method:
Currently, the Ely.by login requires you to enter your username and password directly inside the launcher's interface.

3. Future Security Update:
HOWEVER, this method will be removed soon. I am actively working on replacing it with a secure OAuth2 authorization flow (via your web browser). Please note that your credentials are not stored locally on your device.



# AxiLauncher

**AxiLauncher** — десктопный лаунчер для Minecraft с современным интерфейсом и встроенным обходом сетевых ограничений при скачивании файлов игры.

> **Статус проекта:** Ранняя альфа-версия. Проект находится в активной разработке, возможны ошибки.

## Основные возможности

- **Интерфейс и темы:** Две базовые темы (светлая и монохромная Noir), а также сезонные темы оформления.
- **Авторизация Ely.by:** Aвторизация через Ely.by без сохранения учетных данных внутри лаунчера (в будущем уберу окно ввода логина и паролья).
- **Безопасность:** Использование стандартов изоляции Electron (`contextIsolation`, `sandbox`, `CSP`).
- **Обход сетевых ограничений:** Автоматическое переключение на зеркала (BMCLAPI, FastMinecraftMirror) при загрузке клиента, библиотек и ассетов для предотвращения ошибок `fetch failed`.
- **Интеграция с Modrinth:** Поиск и установка модов, шейдеров и ресурспаков с автоматической фильтрацией под версию и загрузчик выбранной сборки.
- **Автоустановка Java:** Автоматическое определение, загрузка и настройка нужной версии Java (Eclipse Temurin).
- **Вкладка «От автора»:** Подборка сборок, модов и серверов от разработчика.

## Запуск

1. Запустите скачанный файл.
2. **Обход предупреждения SmartScreen:** Из-за отсутствия коммерческой цифровой подписи Windows может заблокировать запуск. В окне предупреждения нажмите **«Подробнее»** → **«Выполнить в любом случае»**.
3. Создайте новую сборку или выберите готовую из списка.

## Технологический стек

- **Ядро:** Electron, Node.js
- **Интерфейс:** React, TypeScript, Tailwind CSS
- **Сборка:** electron-vite, electron-builder

## Важная информация

- **Офлайн-режим:** Вход по локальному никнейму предназначен исключительно для одиночной игры и тестирования сборок на локальных серверах.
- **Безопасность модификаций:** Лаунчер не сканирует загружаемые `.jar` файлы на наличие вредоносного кода. Используйте только проверенные источники (например, встроенный каталог Modrinth).
- **Microsoft Auth:** Поддержка официальных аккаунтов Microsoft находится в разработке.

## План разработки (Roadmap)

- [x] Интеграция Ely.by
- [x] Поддержка зеркал BMCLAPI
- [x] Установка контента с Modrinth
- [x] Темы оформления
- [ ] Интеграция CurseForge API
- [ ] Авторизация через Microsoft
- [ ] Менеджер обновлений сборок





# AxiLauncher

**AxiLauncher** is a desktop launcher for Minecraft featuring a modern interface and built-in network restriction bypass for downloading game files.

> **Project Status:** Early alpha. The project is under active development; bugs may occur.

## Key Features

- **Interface & Themes:** Two base themes (Light and monochrome Noir), along with seasonal themes.
- **Ely.by authorization:** Authorization via Ely.by without storing credentials within the launcher (in the future, I will remove the login and password entry window)
- **Security:** Implements standard Electron isolation features (`contextIsolation`, `sandbox`, `CSP`).
- **Network Bypass:** Automatic fallback to mirrors (BMCLAPI, FastMinecraftMirror) when downloading the client, libraries, and assets to prevent `fetch failed` errors.
- **Modrinth Integration:** Search and install mods, shaders, and resource packs with automatic filtering based on the selected instance's version and mod loader.
- **Automatic Java Installation:** Automatically detects, downloads, and configures the required Java version (Eclipse Temurin).
- **"Author's Picks" Tab:** A curated selection of modpacks, mods, and servers from the developer.

## Getting Started

1. Run the downloaded file.
2. **Bypassing SmartScreen:** Due to the lack of a commercial code-signing certificate, Windows may block the launch. In the warning window, click **More info** → **Run anyway**.
3. Create a new instance or select a pre-configured one from the list.

## Tech Stack

- **Core:** Electron, Node.js
- **Frontend:** React, TypeScript, Tailwind CSS
- **Build Tools:** electron-vite, electron-builder

## Important Information

- **Offline Mode:** Local username login is intended strictly for single-player gameplay and testing modpacks on local servers.
- **Mod Security:** The launcher does not scan downloaded `.jar` files for malware. Only use trusted sources (such as the built-in Modrinth catalog).
- **Microsoft Auth:** Support for official Microsoft accounts is currently in development.

## Roadmap

- [x] Ely.by integration
- [x] BMCLAPI mirror support
- [x] Modrinth content installation
- [x] Custom themes
- [ ] CurseForge API integration
- [ ] Microsoft authentication
- [ ] Modpack update manager

## Feedback



