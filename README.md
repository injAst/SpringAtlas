# SpringAtlas

Desktop-приложение (offline-first) — интерактивный каталог родников на карте **MapLibre GL JS + OpenStreetMap** с локальной базой **SQLite FTS5**, фотогалереей, гидрологическими замерами и обменом пакетами данных `.sapx`.

## Стек
- **Оболочка / Бэкенд:** Tauri 2 + Rust (`rusqlite` bundled + FTS5, `argon2`, `image`, `kamadak-exif`, `zip`, `calamine`, `csv`)
- **Фронтенд:** Svelte 5 + SvelteKit (`adapter-static`) + TypeScript + Vite
- **Карта:** MapLibre GL JS (OpenStreetMap, OpenTopoMap, Esri Satellite, OpenFreeMap — без API-ключей и лимитов)

## Команды разработки
```powershell
npm.cmd install
npm.cmd run check        # проверка типов TypeScript и Svelte
npm.cmd run tauri dev    # запуск desktop-приложения в dev-режиме
npm.cmd run tauri build  # сборка релизных установщиков (NSIS .exe и MSI)
```

## Тесты бэкенда
```powershell
cd src-tauri
cargo test
```

## Документация
- [USER.md](./USER.md) — руководство пользователя
- [ADMIN.md](./ADMIN.md) — руководство администратора
