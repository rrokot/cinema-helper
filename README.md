# Cinema Helper: кнопки Kinogo и Rutracker для Кинопоиска и MyShows

Cinema Helper — расширение для браузера и скрипт для Tampermonkey. Оно добавляет кнопки на страницы фильмов и сериалов на сайтах Кинопоиск (kinopoisk.ru) и MyShows (myshows.me).

- **Kinogo** открывает страницу фильма, сериала или поиска на Kinogo.
- **Rutracker** открывает поиск раздач по названию и году. Чтобы увидеть результаты, войдите в аккаунт Rutracker.

Расширение само ищет фильм на Kinogo и сверяет название, год и тип: фильм или сериал. Если точного совпадения нет, кнопка открывает поиск.

Работает в Chrome и других браузерах на Chromium, в Firefox Developer Edition и в Tampermonkey.

## In English

Cinema Helper is a browser extension and Tampermonkey userscript for Kinopoisk (kinopoisk.ru) and MyShows (myshows.me). It adds two buttons to movie and TV series pages:

- **Kinogo** opens the matching movie or series on Kinogo, or a Kinogo search if there is no exact match.
- **Rutracker** opens a Rutracker torrent search by title and year.

It works in Chrome and other Chromium browsers, Firefox Developer Edition 121+, and Tampermonkey 5.3+. Download it from the [latest release](https://github.com/rrokot/cinema-helper/releases/latest). The interface is in Russian.

## Установка

### Браузеры на Chromium

1. Скачайте архив проекта через **Code → Download ZIP**.
2. Распакуйте архив.
3. Откройте страницу расширений браузера.
4. Включите режим разработчика.
5. Нажмите «Загрузить распакованное».
6. Выберите папку с файлом `manifest.json`.

### Firefox Developer Edition 121+

1. Скачайте [cinema-helper.xpi](https://github.com/rrokot/cinema-helper/releases/latest/download/cinema-helper.xpi).
2. Откройте `about:config`.
3. Установите для `xpinstall.signatures.required` значение `false`. Это разрешит установку пакета без подписи.
4. Откройте `about:addons`.
5. В меню с шестерёнкой выберите «Установить дополнение из файла…».
6. Выберите скачанный файл `cinema-helper.xpi`.

### Tampermonkey 5.3+

1. Откройте [ссылку на установку скрипта](https://github.com/rrokot/cinema-helper/releases/latest/download/cinema-helper.user.js).
2. Подтвердите установку в Tampermonkey.

Если браузер скачал файл, откройте импорт по URL в панели Tampermonkey. Вставьте ссылку на скрипт. Подтвердите установку.

Tampermonkey проверяет эту ссылку на наличие новой версии. Скрипт обновляется по настройкам Tampermonkey.

## Лицензия

[MIT](LICENSE)
