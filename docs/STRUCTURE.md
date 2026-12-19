# Карта Wave

**Начало работы** · [Передача проекта](HANDOFF.md) · [Правила репозитория](../AGENTS.md) · [План](ROADMAP.md) · [Проверки](TESTING.md) · [Данные и архитектура](TECHNICAL.md) · [Обновления](UPDATES.md)

Wave — настольный клиент музыки VK для Windows x64. Рабочий корень содержит `package.json` и каталоги `src/main`, `src/preload`, `src/renderer`. Для запуска из исходников нужны Node.js 24 и npm. Сначала проверьте `git status --short --branch` и `git diff`. Если зависимости установлены, достаточно `npm.cmd start`. Чистая установка зависимостей описана в [DEVELOPMENT.md](../DEVELOPMENT.md).

[От действия к коду](#где-начинать-диагностику) · [VK](#каталог-аккаунт-и-коллекция) · [Данные](#данные-и-обложки) · [Аудио и Windows](#плеер-и-windows) · [Загрузки](#скачивание-и-обслуживание-файлов) · [Тексты](#тексты-песен) · [Интерфейс](#основное-окно-и-медиатека) · [Плеер](#воспроизведение-и-окна) · [CSS](#стили-и-ресурсы) · [OTA](#обновления-из-приложения) · [Скрипты](#инструменты-разработчика) · [Тесты](#стенды-electron) · [Документы](#что-читать)

## Как идёт команда

1. В [index.html](../src/renderer/index.html) скрипты подключены последовательно. [app.js](../src/renderer/app.js) объявляет общие `state`, `$`, `call` и `requireResult`. Поздние скрипты добавляют обработчики и модули `window.Wave…`. Островок загружает собственный [mini.html](../src/renderer/mini.html).
2. Основное окно вызывает `window.music` из [preload.cjs](../src/preload/preload.cjs). Островку доступен `window.desktop` из [mini-preload.cjs](../src/preload/mini-preload.cjs). Мосты передают разрешённые вызовы и события между процессами Electron.
3. [main.cjs](../src/main/main.cjs) при `app.whenReady()` создаёт окна, провайдера и хранилища. Обработчики IPC проверяют отправителя, фрейм и аргументы. В `music:*` команды выбираются из `allowed`, у `personal:request`, `desktop:request` и `updates:*` собственные обработчики. При выходе `before-quit` дожидается сохранения данных и закрывает сервисы.
4. `VkProvider` связывает идентификаторы интерфейса с записями и запросами VK. Смена аккаунта, маршрута или поколения воспроизведения делает запоздалые ответы потенциально неактуальными. Проверяйте эти сценарии при изменении асинхронных операций.

## Где начинать диагностику

| Сценарий | Последовательность вызовов | Первая проверка |
| --- | --- | --- |
| Не открывается список | `navigate → loadRoute` в app.js, затем `VkProvider.library / playlist`, `PlaylistCache`, затем `applyRouteCache → trackList` | `tests/provider-regression.test.cjs` и `tests/ui-playback.test.cjs` |
| Нет звука | `playSelection → playTrack → call('play') → VkProvider.play → NativePlayer.play`. Команда `music:playback-command` доходит до `media-player.js`, событие `music:media-event` возвращается в `NativePlayer.accept` | `tests/native-player.test.cjs` и `tests/media-player.test.cjs` |
| Статус скачивания расходится с лайком | `likes.js → mutate → quickOwnership`, затем `attachDownloadPreferences` и `DownloadManager.add`. Сопоставление копий и псевдонимов находится в `PersonalService.view` | `tests/download-preferences.test.cjs` и `tests/likes.test.cjs` |
| Не сохраняется отметка | `openEditor → mutate → personal:request → PersonalService.request → TrackMoments.request`. Переход по отметке вызывает `WaveSong.jump` | `tests/track-moments.test.cjs` и `report.trackMoments` |
| Островок прыгает или перекрывает Wave | `MiniIsland.toggle / collapse → publish → desktop:state → move / reflect → acknowledge → settle`. Проверить идентификатор перехода и размер окна | `tests/playback126.test.cjs` и `report.singleCollapse` |
| Подсказка громкости сдвигает окно | `volume-writer.js` создаёт `.volume-track`. `show → position` рассчитывает границы подсказки, `finish` скрывает её при отпускании | `report.miniVolumeEdges` в `tests/electron/discovery-ui.cjs` |
| Обновление не ставится | `GithubUpdater.check / download → ota-manifest.route → UpdateManager.stageMany → ota-stage.stage → install` | `tests/ota.test.cjs` и `npm.cmd run test:updates-electron` |

В таблицах ниже названия файлов ведут к исходникам. Имена функций удобно искать через `rg -n`. Разделы соответствуют задачам, а имена тестов в [TESTING.md](TESTING.md) подсказывают, что запускать адресно.

## Каталог, аккаунт и коллекция

| Файл | Назначение и точки входа |
| --- | --- |
| [provider.cjs](../src/main/provider.cjs) | `VkProvider` управляет сеансом и командами. `restore` возвращает сохранённые данные, `absorbRows` и `absorbPlaylists` регистрируют записи, `mutate` меняет коллекцию, `scheduleSave` планирует снимок. |
| [vk-http.cjs](../src/main/vk-http.cjs) | `VkHttpClient.connect` устанавливает сеанс, `call / request` выполняют запросы, `audioRow / playlistRow` преобразуют ответы. `resolveAudio` получает источник звука. |
| [network-provider.cjs](../src/main/network-provider.cjs) | `loadLibrary / loadPlaylist` заполняют каталог. `search / searchPage / more` отвечают за страницы выдачи, `artist` загружает исполнителя. |
| [account-provider.cjs](../src/main/account-provider.cjs) | `logout` останавливает запросы и воспроизведение, сбрасывает сеанс, списки и временные идентификаторы. |
| [request-scheduler.cjs](../src/main/request-scheduler.cjs) | `RequestScheduler.run / pump` ставят запросы в очередь и распределяют доступные слоты. `cancelAll` отменяет незавершённые операции. |
| [engines.cjs](../src/main/engines.cjs) | `ElectronEngine` управляет окном VK. `CdpEngine` обслуживает отдельный исследовательский запуск. |
| [catalog.cjs](../src/main/catalog.cjs) | Браузерный путь. `collect` читает строки, `scrollScope` прокручивает область, `findAndPlay` находит песню на странице. |
| [social-catalog.cjs](../src/main/social-catalog.cjs) | `PersonalService.handle → SocialCatalog.request` читает страницы друзей, песен и плейлистов. `news / readNews` проверяют подписки и собирают релизы. Тесты в `social-catalog.test.cjs`. |
| [artist-exclusions.cjs](../src/main/artist-exclusions.cjs) | `PersonalService.request → request` меняет локальный список аккаунта. `normalize` проверяет сохранённые правила. Тесты в `artist-exclusions.test.cjs`. |
| [artist-catalog.cjs](../src/main/artist-catalog.cjs) | `readArtist` разбирает страницу исполнителя. `releaseKind` отличает виды релизов, `artistArtwork` выбирает изображение. |
| [search-catalog.cjs](../src/main/search-catalog.cjs) | `CatalogSearch.read` получает результаты, `parsePage` и `artistEntity` разбирают страницу и карточки. |
| [search-history.cjs](../src/main/search-history.cjs) | `historyData` проверяет сохранённые запросы, `historyRequest` обрабатывает действия с историей. |
| [home-feed.cjs](../src/main/home-feed.cjs) | `readFeed / collectFeed` собирают секции главной. `merge` объединяет результаты и продолжения. |
| [library-folders.cjs](../src/main/library-folders.cjs) | `folderData` проверяет сохранённые папки, `folderRequest` выполняет команды локальной организации медиатеки. |
| [collection-management.cjs](../src/main/collection-management.cjs) | `details` и `artistState` читают права и состояние. `manage / apply` выполняют операции со списками и подписками. `cleanupReferences` убирает устаревшие связи. |
| [collection-editor.cjs](../src/main/collection-editor.cjs) | `validateCommand` проверяет входные данные. `CollectionEditor` и `verifyPlaylist` обслуживают редактирование через страницу VK. |
| [collection-batch.cjs](../src/main/collection-batch.cjs) | `preview` готовит план массовой операции, `execute` выполняет его, `cancel` останавливает оставшиеся шаги. |
| [quick-ownership.cjs](../src/main/quick-ownership.cjs) | `quickOwnership / verifyOwnership` проверяют принадлежность записи и результат лайка, включая новый идентификатор копии. |
| [music-links.cjs](../src/main/music-links.cjs) | `parseMusicLink` разбирает ссылку VK, `resolveMusicLink` находит объект, `copyMusicLink` копирует публичный адрес. |
| [mix-config.cjs](../src/main/mix-config.cjs) | `config / options / seed` разбирают доступные настройки и исходную песню либо исполнителя для Микса. |
| [mix-session.cjs](../src/main/mix-session.cjs) | `MixSession.command / more` запускают и пополняют поток. `exclude` исключает песню, `stop / clear` завершают сеанс. |
| [mix-feedback.cjs](../src/main/mix-feedback.cjs) | `MixFeedback.command` обрабатывает «Не рекомендовать», отмену и проверку результата. |

## Данные и обложки

| Файл | Назначение и точки входа |
| --- | --- |
| [personal-service.cjs](../src/main/personal-service.cjs) | `PersonalService.handle` упорядочивает команды, `request` выбирает обработчик, `view` собирает историю и скачанное, `recommendations` обновляет подборки. |
| [personal-library.cjs](../src/main/personal-library.cjs) | `PersonalLibrary.account / save` открывают и записывают зашифрованный индекс. `samplePlayback` учитывает прослушивание, `saveLikedOrder` запоминает порядок лайков. |
| [listening-recaps.cjs](../src/main/listening-recaps.cjs) | `ListeningRecaps.sample` накапливает статистику. `archive / view` возвращают итоги месяца, `invitation` решает, когда предложить их открыть. |
| [track-moments.cjs](../src/main/track-moments.cjs) | `TrackMoments.request` читает, создаёт, переименовывает и удаляет отметки. `write` заменяет файл через временную копию. |
| [metadata-store.cjs](../src/main/metadata-store.cjs) | `normalizePayload` валидирует сохранённый каталог, `MetadataStore.load / save` восстанавливают и сохраняют его. |
| [playlist-cache.cjs](../src/main/playlist-cache.cjs) | `PlaylistCache.initial / fill` загружают список порциями. `snapshot / read` отдают состояние с версией и полнотой данных. |
| [content-cache.cjs](../src/main/content-cache.cjs) | `TrackContentCache.merge` объединяет неполные данные песни, `contentFor` возвращает ранее известные поля. |
| [navigation-meta.cjs](../src/main/navigation-meta.cjs) | `trackMeta` выбирает поля для навигации. `cover / artistRoute` фильтруют адреса обложек и артистов. |
| [album-metadata.cjs](../src/main/album-metadata.cjs) | `applyAlbum` обновляет подтверждённое название релиза у связанных записей. |
| [track-album.cjs](../src/main/track-album.cjs) | `trackAlbum` разрешает альбом конкретной записи и возвращает данные для перехода. |
| [artwork-sources.cjs](../src/main/artwork-sources.cjs) | `candidates / best` выбирают подходящий вариант обложки из доступных источников. |
| [artwork-content-cache.cjs](../src/main/artwork-content-cache.cjs) | `ArtworkContentCache.get / getSized` переиспользуют изображение и подготавливают нужный размер. `trim / purge` ограничивают объём кэша. |
| [cover-palette.cjs](../src/main/cover-palette.cjs) | `palette` извлекает основной цвет обложки списка. `decode` уменьшает изображение перед расчётом. |
| [playlist-covers.cjs](../src/main/playlist-covers.cjs) | `PlaylistCovers.save / read / thumbnails` хранят локальные обложки своих плейлистов и миниатюры боковой панели. |

## Плеер и Windows

| Файл | Назначение и точки входа |
| --- | --- |
| [native-player.cjs](../src/main/native-player.cjs) | `NativePlayer.play / recover` запускают и восстанавливают поток. `prepare / transition` готовят следующую песню и запускают переход, `accept` принимает ответ плеера. |
| [local-media.cjs](../src/main/local-media.cjs) | `HybridProxy.open` выбирает локальную или сетевую запись. `LocalMedia.handle` обслуживает диапазон байтов файла для перемотки. |
| [media-proxy.cjs](../src/main/media-proxy.cjs) | `MediaProxy.open / handle` выдают временный локальный адрес и передают аудио. `rewrite` преобразует ссылки в HLS. |
| [shuffle-scope.cjs](../src/main/shuffle-scope.cjs) | `shuffleScope` строит ключ случайного порядка для аккаунта, списка, фильтра и сортировки. Повторные вхождения песни получают отдельные ключи. |
| [windows-integration.cjs](../src/main/windows-integration.cjs) | `WindowsIntegration.init` создаёт трей и подключает островок. `action / publish` передают команды и состояние. `update / persist / restore` сохраняют очередь и позицию. |
| [desktop-store.cjs](../src/main/desktop-store.cjs) | `preferences / playback` проверяют данные, `DesktopStore.load / save` читают и записывают настройки и состояние. |
| [mini-island.cjs](../src/main/mini-island.cjs) | `bounds / relative / fold` рассчитывают геометрию. `MiniIsland.syncVisibility` учитывает фокус Wave, `onShortcut` обрабатывает хоткей, `settle` завершает переход. |
| [island-outside-click.cjs](../src/main/island-outside-click.cjs) | `observeOutsideClick` получает событие клика снаружи, `waitForShortcutRelease` ждёт отпускания клавиши. Обе функции запускают Windows-помощник. |
| [sleep-timer.cjs](../src/main/sleep-timer.cjs) | `SleepTimer.set / fire / ended` управляют остановкой по времени или в конце песни. |
| [mouse-navigation.cjs](../src/main/mouse-navigation.cjs) | `attachMouseNavigation` передаёт команды боковых кнопок окна в интерфейс. |
| [karaoke-prototype.cjs](../src/main/karaoke-prototype.cjs) | `KaraokePrototype.start / cancel` управляют задачей обработки WAV. `preview / save` возвращают результат и экспортируют файл. |
| [karaoke-worker.cjs](../src/main/karaoke-worker.cjs) | `inspectWav` проверяет формат и границы, `instrumental` ослабляет центральный сигнал в диапазоне голоса. |
| [diagnostics.cjs](../src/main/diagnostics.cjs) | `Diagnostics.record / report` собирают ограниченный диагностический отчёт. |
| [stdio-guard.cjs](../src/main/stdio-guard.cjs) | `installStdioGuard` обрабатывает ошибки потоков вывода процесса. |

## Скачивание и обслуживание файлов

| Файл | Назначение и точки входа |
| --- | --- |
| [download-manager.cjs](../src/main/downloads/download-manager.cjs) | `add / pump / runJob` ставят задачи и управляют параллельностью. `reserve` учитывает квоту, `locate` проверяет локальную копию, `remove` удаляет её. |
| [download-queue.cjs](../src/main/downloads/download-queue.cjs) | `DownloadQueue.load / save` сохраняют незавершённые загрузки и состояние частичных файлов. |
| [download-preferences.cjs](../src/main/downloads/download-preferences.cjs) | `attachDownloadPreferences` подключает автоскачивание новых лайков, `repairLegacyAliases` восстанавливает связи старых записей. |
| [download-http.cjs](../src/main/downloads/download-http.cjs) | `requestAudio / retryRead` читают поток с повторами, `responseError` классифицирует HTTP-ошибки. |
| [hls-download.cjs](../src/main/downloads/hls-download.cjs) | `parseManifest` разбирает список сегментов, `tsAudio` извлекает аудио, `validateAdts` проверяет формат AAC. |
| [audio-duration.cjs](../src/main/downloads/audio-duration.cjs) | `frameDuration` оценивает длительность по аудиокадрам. |
| [download-validator.cjs](../src/main/downloads/download-validator.cjs) | `validateDownload` сверяет длительность и проверяет воспроизводимость в изолированном Electron. |
| [mp3-tags.cjs](../src/main/downloads/mp3-tags.cjs) | `writeTags` записывает теги и проверяет сохранность аудиоданных. |
| [offline-artwork.cjs](../src/main/downloads/offline-artwork.cjs) | `saveArtwork` сохраняет обложку вместе с песней. `OfflineArtwork.url / handle` обеспечивают доступ без сети. |
| [storage-maintenance.cjs](../src/main/downloads/storage-maintenance.cjs) | `StorageMaintenance.check / move / tag` проверяют, переносят и дополняют файлы. `copyVerified` сверяет копию перед переключением. |

## Тексты песен

| Файл | Назначение и точки входа |
| --- | --- |
| [lyrics-service.cjs](../src/main/lyrics/lyrics-service.cjs) | `lyrics` выбирает между офлайн-текстом, кэшем и запросом к источникам. |
| [lyrics-sources.cjs](../src/main/lyrics/lyrics-sources.cjs) | `LyricsSources.get / find` ищут текст. `matches` проверяет соответствие, `geniusText` очищает разметку Genius. |
| [vk-lyrics.cjs](../src/main/lyrics/vk-lyrics.cjs) | `vkLyrics` разбирает текст и метки времени VK. |
| [lyrics-cache-data.cjs](../src/main/lyrics/lyrics-cache-data.cjs) | `normalize` оставляет допустимые поля для кэша. |
| [offline-lyrics.cjs](../src/main/lyrics/offline-lyrics.cjs) | `OfflineLyrics.read / save / remove` обслуживают постоянный текст скачанной песни. |

## Основное окно и медиатека

| Файл | Назначение и точки входа |
| --- | --- |
| [index.html](../src/renderer/index.html) | Каркас окна, диалоги, фильтры, плеер, порядок CSS и JS, политика загрузки ресурсов. |
| [app.js](../src/renderer/app.js) | `navigate / travel / loadRoute` меняют раздел. `cachePoll` подхватывает страницы. `playSelection / next / previous` управляют порядком песен. `applySession` обрабатывает смену аккаунта. |
| [account-profile.js](../src/renderer/account-profile.js) | `session` обновляет отображение профиля и состояние входа. |
| [account-updates.js](../src/renderer/account-updates.js) | Меню профиля, экран настроек, проверка, загрузка, установка и откат обновлений. |
| [settings-layout.js](../src/renderer/settings-layout.js) | После `DOMContentLoaded` группирует уже созданные элементы настроек. При добавлении секции проверьте селектор и порядок скриптов. |
| [home-feed-ui.js](../src/renderer/home-feed-ui.js) | `paint` обновляет карточки рекомендаций по идентификаторам и отображает частичные результаты. |
| [search-ui.js](../src/renderer/search-ui.js) | `submit` запускает поиск, `drawHistory` показывает историю, `paintCards` выводит карточки результатов. |
| [artist-ui.js](../src/renderer/artist-ui.js) | `select / render` переключают популярные треки и релизы, `remember` сохраняет прокрутку вкладки. |
| [artist-navigation.js](../src/renderer/artist-navigation.js) | `render` перемещает сортировку и панель треков в строку активной вкладки артиста. |
| [album-meta.js](../src/renderer/album-meta.js) | `apply` обновляет сведения об альбоме в видимых записях и контексте воспроизведения. |
| [hero-details.js](../src/renderer/hero-details.js) | `render` показывает описание списка и обложку. `paintTint` задаёт градиент, `setPlaylistCover` применяет локальную замену. |
| [library-panel.js](../src/renderer/library-panel.js) | `apply / collapse / save` задают ширину и свёрнутое состояние левой панели. |
| [responsive-library.js](../src/renderer/responsive-library.js) | Переносит медиатеку в диалог на узком экране и возвращает в основную раскладку. |
| [library-view.js](../src/renderer/library-view.js) | `receive / save` синхронизируют вид и сортировку медиатеки. |
| [library-menus.js](../src/renderer/library-menus.js) | `open` создаёт привязанное к кнопке меню, управляет вложенными действиями и фокусом. |
| [library-folders.js](../src/renderer/library-folders.js) | `paint / reconcile` обновляют дерево папок. `move / dropZone` обрабатывают перемещение списков. |
| [playlist-controls.js](../src/renderer/playlist-controls.js) | `paint` размещает сортировку и поиск в шапке. `resetSearch` убирает фильтр при смене списка. |
| [playlist-editor.js](../src/renderer/playlist-editor.js) | `open / apply` управляют редактированием плейлиста, `draw` формирует предпросмотр обрезки обложки. |
| [collection-management-ui.js](../src/renderer/collection-management-ui.js) | `membership / deletePlaylist` управляют добавлением и удалением. `render` учитывает права на объект. |
| [collection-tools.js](../src/renderer/collection-tools.js) | `activate / setSelected` меняют выделение, `prepare / execute` проводят массовые действия, `renderReport` показывает результат. |
| [selection-model.js](../src/renderer/selection-model.js) | `create / toggle / all / ids` хранят выбор строк с учётом повторных вхождений. |
| [likes.js](../src/renderer/likes.js) | `createLikes` координирует ожидающие лайки и обновляет экземпляры одной записи в интерфейсе. |
| [row-actions.js](../src/renderer/row-actions.js) | `update` отражает лайк и состояние загрузки в строке трека. |
| [social-ui.js](../src/renderer/social-ui.js) | `loadRoute → view` открывает друзей и музыку. `navigate → loadNews` заполняет главную. В Electron проверяется `report.social`. |
| [artist-exclusions.js](../src/renderer/artist-exclusions.js) | `load / change` читают и меняют правила через личную медиатеку. `render` обновляет кнопку артиста. |
| [artist-rules.js](../src/renderer/artist-rules.js) | Общая проверка `excludes` для `nextPlayable`, подготовки переходов и `MixSession.more`. |
| [personal.js](../src/renderer/personal.js) | `refresh / paint` обновляют личные разделы. `downloadState` связывает статус с записью, `storageOperation` управляет обслуживанием файлов. |
| [recaps.js](../src/renderer/recaps.js) | `archive / selectMonth / draw` открывают результаты месяца. `check` проверяет приглашение при запуске. |
| [music-links.js](../src/renderer/music-links.js) | `open / copy` вызывают обработку музыкальных ссылок в основном процессе. |
| [virtual-list.js](../src/renderer/virtual-list.js) | `Heights` хранит измерения строк. `range / commit` ограничивают DOM, `anchor / restore` сохраняют позицию при обновлении. |
| [image-cache.js](../src/renderer/image-cache.js) | `watch / attach` регистрируют изображения, `sweep` ограничивает число декодированных копий, `revalidate` запрашивает актуальные данные. |
| [cover-color.js](../src/renderer/cover-color.js) | `dominant` выбирает преобладающий цвет из пикселей. Один расчёт для обложек плейлистов и островка. |

## Воспроизведение и окна

| Файл | Назначение и точки входа |
| --- | --- |
| [media-player.js](../src/renderer/media-player.js) | `load` создаёт аудиоэлемент и при необходимости Hls.js. Обработчик `onPlaybackCommand` переключает текущую, подготовленную и затухающую песню. `report` возвращает состояние. |
| [playback-transitions.js](../src/renderer/playback-transitions.js) | `candidate / tick` планируют предзагрузку, `advance` выполняет переход, `invalidate` освобождает устаревшую подготовку. |
| [equalizer.js](../src/renderer/equalizer.js) | `normalize / migrate` приводят сохранённые пресеты к текущему формату. `graph / attach` подключают источники, `makeup` компенсирует уровень EQ, `selectOutput` меняет аудиовыход. |
| [equalizer-controls.js](../src/renderer/equalizer-controls.js) | `open / render / edit / store` управляют панелью, шестью полосами, пресетами и сохранением. |
| [audio-output.js](../src/renderer/audio-output.js) | `refresh` перечисляет выходы, `announceFallback` возвращает системное устройство при потере выбранного. |
| [volume-writer.js](../src/renderer/volume-writer.js) | `VolumeWriter.set / pump / idle` объединяют запросы изменения громкости. `position / show / hide` управляют процентом над ползунком. |
| [shuffle-memory.js](../src/renderer/shuffle-memory.js) | `identify / apply` восстанавливают случайный порядок, `cycle` учитывает добавления и удаления, `remember` фиксирует сыгранное. |
| [mix-ui.js](../src/renderer/mix-ui.js) | `open / more / afterPlay` запускают и пополняют VK Микс. `drawSettings` строит меню доступных параметров. |
| [mix-feedback.js](../src/renderer/mix-feedback.js) | `act / render` обрабатывают дизлайк и состояние подтверждения, проверки и отмены. |
| [song-view.js](../src/renderer/song-view.js) | `open / update` показывают развёрнутый плеер. `lyrics / tick` синхронизируют текст, `jump` перематывает к отметке. |
| [lyrics-timing.js](../src/renderer/lyrics-timing.js) | `parse / normalize / current` извлекают временные метки и находят строку для текущей позиции. |
| [track-moments.js](../src/renderer/track-moments.js) | `openEditor` фиксирует секунду при нажатии, `mutate` сохраняет изменения, `render` выводит метки и действия. |
| [karaoke.js](../src/renderer/karaoke.js) | Пробная обработка WAV. `startVersion` переключает дорожки на одной позиции, `sync` подсвечивает строку LRC. Проверка в `report.karaokePosition`. |
| [windows-integration.js](../src/renderer/windows-integration.js) | `publish` отдаёт снимок плеера в main. `command` принимает действия трея и островка, `restore` возвращает позицию, `paintMiniButton` показывает включённый режим. |
| [mini.html](../src/renderer/mini.html) | Отдельная разметка компактной капсулы и раскрытой панели. |
| [mini.js](../src/renderer/mini.js) | `render / renderTransport / renderLevel` показывают трек и состояние. `action` пересылает действия плееру, `changeVolume` меняет громкость. |
| [mini-island.js](../src/renderer/mini-island.js) | `tint / syncCover` меняют обложку и фон. `move / reflect / showContent` разделяют форму окна и видимость элементов. `acknowledge / revealCompact` завершают сворачивание. |
| [island-settings.js](../src/renderer/island-settings.js) | `paint / configure` связывают выбор монитора, хоткей, сброс положения и переключатель с главным процессом. |
| [track-wave.js](../src/renderer/track-wave.js) | `update / sweep` управляют индикатором текущей записи и паузой анимации. |
| [keyboard.js](../src/renderer/keyboard.js) | `createKeyboard` обрабатывает клавиатуру с учётом фокуса, полей ввода и модальных окон. |
| [mouse-navigation.js](../src/renderer/mouse-navigation.js) | `navigateMouse` обрабатывает «Назад» и «Вперёд» с мыши. |
| [window-chrome.js](../src/renderer/window-chrome.js) | Синхронизирует видимую подпись окна с заголовком документа. |
| [dialog-manager.js](../src/renderer/dialog-manager.js) | Открытие и закрытие диалогов, выбор и возврат фокуса. |
| [select-controls.js](../src/renderer/select-controls.js) | `watch / sync` отслеживают изменения select, `open / place` показывают и размещают список. |
| [toasts.js](../src/renderer/toasts.js) | `WaveToast.show / clear` управляют временными уведомлениями и действиями. |
| [icons.js](../src/renderer/icons.js) | `WaveIcons.set` выбирает SVG и переключает слои иконки. |
| [motion.js](../src/renderer/motion.js) | `createMotion / run / exit` запускают и прерывают переходы с учётом доступности. |
| [motion-details.js](../src/renderer/motion-details.js) | `fade` анимирует смену содержимого по ключу, `stop` завершает активные эффекты. |
| [ui-polish.js](../src/renderer/ui-polish.js) | `range` обновляет заполнение ползунков, модуль добавляет справку F1 и номер версии в настройках. |

## Стили и ресурсы

| Файл | Назначение и точки входа |
| --- | --- |
| [theme.css](../src/renderer/theme.css) | Палитра, цветовые роли, дорожки ползунков и всплывающий процент громкости. |
| [styles.css](../src/renderer/styles.css) | Базовые стили окна, медиатеки, списка треков и плеера. |
| [design.css](../src/renderer/design.css) | Сетка основных областей, размеры и состояния кнопок, карточек и плеера. |
| [refinements.css](../src/renderer/refinements.css) | Заголовок окна, плотность элементов, отступы и переопределения цветов. |
| [interface.css](../src/renderer/interface.css) | Меню, уведомления и адаптивные элементы управления. |
| [polish.css](../src/renderer/polish.css) | Интерактивные состояния кнопок, фокус, ползунки и всплывающие меню. |
| [details-polish.css](../src/renderer/details-polish.css) | Детали шапок, обложек и дополнительных действий интерфейса. |
| [motion-details.css](../src/renderer/motion-details.css) | Переходы и режим уменьшенного движения. |
| [song-view.css](../src/renderer/song-view.css) | Развёрнутый плеер, текст, отметки и полноэкранный режим. |
| [mini.css](../src/renderer/mini.css) | Базовые размеры и раскладка мини-плеера. |
| [mini-design.css](../src/renderer/mini-design.css) | Метаданные, кнопки, регулятор громкости и адаптивные правила мини-плеера. |
| [mini-island.css](../src/renderer/mini-island.css) | Форма, градиент, границы перехода, размеры и видимость двух состояний капсулы. |
| [artist.css](../src/renderer/artist.css) | Страница артиста, вкладки и сетка релизов. |
| [collection-tools.css](../src/renderer/collection-tools.css) | Выделение и массовые действия. |
| [equalizer.css](../src/renderer/equalizer.css) | Панель эквалайзера, график и ползунки. |
| [library-folders.css](../src/renderer/library-folders.css) | Дерево папок и зоны перетаскивания. |
| [mix.css](../src/renderer/mix.css) | Карточка VK Микса, настройки и обратная связь. |
| [social.css](../src/renderer/social.css) | Вкладка друзей, новости исполнителей, настройки исключений и проба караоке. |
| [personal.css](../src/renderer/personal.css) | Личные разделы, загрузки и итоги месяца. |
| [search.css](../src/renderer/search.css) | Поисковая выдача, история и карточки. |
| [fonts.css](../src/renderer/fonts.css) | Подключение локальных наборов Inter из `fonts/`. Лицензия лежит в `fonts/Inter-LICENSE.txt`. |
| [liked-cover.svg](../src/renderer/liked-cover.svg) | Иллюстрация «Мне нравится». |
| [mix-mark.svg](../src/renderer/mix-mark.svg) | Иллюстрация VK Микса. |
| [vendor/hls.min.js](../src/renderer/vendor/hls.min.js) | Встроенная библиотека HLS. Условия использования находятся в `vendor/hls.LICENSE`. |

## Обновления из приложения

| Файл | Назначение и точки входа |
| --- | --- |
| [github-updater.cjs](../src/main/updates/github-updater.cjs) | `GithubUpdater.check / download` читают Latest и загружают выбранные подписанные пакеты. `cancel` отменяет загрузку. |
| [update-manager.cjs](../src/main/updates/update-manager.cjs) | `compare / manifest` проверяют порядок версий и подпись. `stage / stageMany / install` готовят и запускают установку либо откат. |
| [ota-manifest.cjs](../src/main/updates/ota-manifest.cjs) | `read` проверяет подписанный каталог, `route` выбирает маршрут по суммарному размеру. |
| [ota-stage.cjs](../src/main/updates/ota-stage.cjs) | `readPackage` проверяет конверт и тело, `stage` строит единый план применения и возврата для цепочки пакетов. |
| [file-update.cjs](../src/main/updates/file-update.cjs) | `tree / hash` фиксируют содержимое дерева, `createPatch` строит дельту, `verifyBase` проверяет основу. |
| [runtime-update.cjs](../src/main/updates/runtime-update.cjs) | `appFile` отделяет файлы приложения от среды Electron. `create / decode` упаковывают и проверяют резервный вариант. |
| [disk-fs.cjs](../src/main/updates/disk-fs.cjs) | В Electron возвращает `original-fs` для чтения ASAR как файла, в Node.js использует обычный fs. |
| [installer-launch.cjs](../src/main/updates/installer-launch.cjs) | `launchInstaller` передаёт задание помощнику Windows. |
| [startup-health.cjs](../src/main/updates/startup-health.cjs) | `StartupHealth.start / clean` отмечают начало и штатное завершение сеанса. |

## Инструменты разработчика

| Файл | Назначение и точки входа |
| --- | --- |
| [prepare.cjs](../scripts/prepare.cjs) | Подготавливает иконки и Windows-компонент перед упаковкой. |
| [build-island-click.cjs](../scripts/build-island-click.cjs) | `buildIslandClick` компилирует обработчик кликов и хоткея из C# при запуске и сборке. |
| [test-discovery-ui.cjs](../scripts/test-discovery-ui.cjs) | Запускает основной изолированный стенд интерфейса, переносит отчёт и снимки в `work/`. |
| [test-artist-ui.cjs](../scripts/test-artist-ui.cjs) | Проверяет вкладки артиста, фокус, масштаб и доступность. |
| [test-electron-updates.cjs](../scripts/test-electron-updates.cjs) | Создаёт временные ASAR и проверяет обновление и откат внутри Electron. |
| [profile-electron.cjs](../scripts/profile-electron.cjs) | Профилирует интерфейс на изолированном наборе данных. |
| [benchmark-karaoke.py](../scripts/benchmark-karaoke.py) | Сравнивает обработку синтетических стереосигналов с известными дорожками. |
| [acquire-ota-bases.cjs](../scripts/acquire-ota-bases.cjs) | Получает и восстанавливает исторические основы из проверенных вложений релизов. |
| [package-update.cjs](../scripts/package-update.cjs) | Создаёт и подписывает отдельный пакет с проверкой версий ASAR. |
| [package-ota.cjs](../scripts/package-ota.cjs) | Проверяет пакеты и подписывает общий каталог обновлений. |
| [build-ota-release.cjs](../scripts/build-ota-release.cjs) | Собирает дельты, резервный пакет, каталог и контрольные суммы из указанных основ. |
| [release.cjs](../scripts/release.cjs) | `preflight` сверяет комплект, `publish` возобновляет загрузку в черновик и проверяет хеши. |
| [clean-artifacts.cjs](../scripts/clean-artifacts.cjs) | `clean` показывает план или удаляет старые именованные сборки в `dist/`. |

## Сборочные ресурсы

| Файл | Назначение и точки входа |
| --- | --- |
| [windows/installer.nsh](../build/windows/installer.nsh) | Дополнительные действия установщика NSIS, включая сохранение установщика для восстановления. |
| [windows/apply-update.ps1](../build/windows/apply-update.ps1) | Применяет план замены файлов после выхода Wave и обрабатывает откат. |
| [windows/island-click.cs](../build/windows/island-click.cs) | `OnMouse` проверяет границу окна. `WaitForRelease` ожидает отпускания заданной клавиши. |
| [update-public.pem](../build/update-public.pem) | Открытый ключ проверки подписи пакетов и каталога. |

## Стенды Electron

| Файл | Назначение и точки входа |
| --- | --- |
| [discovery-ui.cjs](../tests/electron/discovery-ui.cjs) | Проверяет главную, поиск, альбомы, Микс, громкость, островок и «Моменты». Здесь же создаются снимки интерфейса. |
| [discovery-preload.cjs](../tests/electron/discovery-preload.cjs) | Подставляет ответы музыкального API и события состояния для основного окна. |
| [mini-motion-preload.cjs](../tests/electron/mini-motion-preload.cjs) | Имитирует мост компактного плеера, сохраняет вызванные команды и подтверждения переходов. |
| [artist-ui.cjs](../tests/electron/artist-ui.cjs) | Проверяет карточку исполнителя и навигацию по релизам. |
| [artist-preload.cjs](../tests/electron/artist-preload.cjs) | Имитирует данные артиста и ответы на действия. |
| [update-files.cjs](../tests/electron/update-files.cjs) | Проверяет применение и откат файлов через настоящий Electron и виртуальный ASAR. |
| [performance-ui.cjs](../tests/electron/performance-ui.cjs) | Снимает показатели интерфейса для `profile-electron.cjs`. |

## Общие средства тестов

| Файл | Назначение и точки входа |
| --- | --- |
| [async.cjs](../tests/helpers/async.cjs) | Ожидание асинхронных условий с ограничением времени. |
| [downloads.cjs](../tests/helpers/downloads.cjs) | Временная медиатека, аудиофайлы и тестовые задания скачивания. |
| [equalizer-audio.js](../tests/helpers/equalizer-audio.js) | Измерение отклика эквалайзера через OfflineAudioContext. |
| [release.cjs](../tests/helpers/release.cjs) | Фикстуры для сценариев публикации и артефактов. |
| [renderer.cjs](../tests/helpers/renderer.cjs) | Имитация окружения renderer для тестов без запуска всего приложения. |

## Корень и рабочие каталоги

- [package.json](../package.json) задаёт вход, команды, зависимости, файлы ASAR, имена сборок и параметры OTA. [package-lock.json](../package-lock.json) фиксирует дерево npm.
- [Start-Wave.cmd](../Start-Wave.cmd) запускает Electron напрямую. [Start-Research-Session.cmd](../Start-Research-Session.cmd) включает исследовательский сеанс. Для обычной разработки используйте `npm.cmd start`, чтобы выполнился `prestart`.
- [ci.yml](../.github/workflows/ci.yml) проверяет Windows-сборку на main и в PR. [build.yml](../.github/workflows/build.yml) создаёт установщик по ручному запуску. [assets/icons](../assets/icons/) содержит знак Wave и его варианты для Windows.
- [tests/](../tests/) содержит предметные файлы `*.test.cjs`. [tests/fixtures](../tests/fixtures/README.md) описывает обезличенные данные. [TESTING.md](TESTING.md) связывает области проверки с наборами тестов.
- `work/` в репозитории используется для временных стендов и снимков. `dist/win-unpacked` и подписанный каталог текущей версии нужны для следующей сборки. Порядок сохранения основы и проверки подписей описан в [UPDATES.md](UPDATES.md).
- `graphify-out/` — необязательный локальный граф. Он может отставать от кода, особенно для поздних модулей и IPC. Для быстрого поиска связей используйте `graphify query "VkProvider NativePlayer" --budget 600` и проверяйте результат по файлам.

## Что читать

| Задача | Документ |
| --- | --- |
| Познакомиться с приложением и скачать | [README.md](../README.md) |
| Установить, настроить и обновить Wave | [USER-GUIDE.md](USER-GUIDE.md) |
| Запустить/изменить/собрать форк | [DEVELOPMENT.md](../DEVELOPMENT.md) |
| Сохранить текущий внешний вид | [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) |
| Понять действующие анимации | [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#движение-и-доступность), [аудит 1.1.7](MOTION-AUDIT.md) |
| Понять модули и форматы данных | [TECHNICAL.md](TECHNICAL.md) |
| Собрать, подписать, выпустить или откатить обновление | [UPDATES.md](UPDATES.md) |
| Понять скачивание и его ограничения | [DOWNLOADS-PLAN.md](DOWNLOADS-PLAN.md) |
| Почему выпуск занимал много времени / быстрый цикл | [PERFORMANCE.md](PERFORMANCE.md), [AGENTS.md](../AGENTS.md) |
| Исторические отчёты и выпущенные этапы | [archive/](archive/README.md) |
| Правила и история тестов | [TESTING.md](TESTING.md) |
| Фактически выполненные проверки/установка и их границы | [VALIDATION.md](VALIDATION.md) |
| Что отложено и что планировать дальше | [ROADMAP.md](ROADMAP.md), [сверка возможностей 1.2](ROADMAP-AUDIT-1.2.md) |
| Сравнение Spotify/VK/Wave и основания плана 1.2 | [MUSIC-FEATURE-STUDY.md](MUSIC-FEATURE-STUDY.md) |
| Причины решений и исторические срезы | [ROADMAP-AUDIT.md](archive/ROADMAP-AUDIT.md), [DESIGN-AUDIT.md](archive/DESIGN-AUDIT.md) |
| Лайки/тексты | [VK-OWNERSHIP.md](VK-OWNERSHIP.md), [LYRICS-TIMING.md](LYRICS-TIMING.md) |
| История версий / текущая публикация | [CHANGELOG.md](CHANGELOG.md) / [LATEST.md](../releases/LATEST.md) |

Исследовательские отчёты Spotify и сторонних загрузчиков не заменяют текущую спецификацию и не доказывают работу чужого приложения. Лицензии — [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), правила сообщений — [SECURITY.md](../SECURITY.md).

### Подробности по подсистемам

- [Аудиотракт и EQ](AUDIO-PIPELINE.md), [Микс](VK-MIX.md), [караоке](KARAOKE-STUDY.md).
- [Кэш контента](CONTENT-CACHE.md), [тексты скачанных песен](OFFLINE-LYRICS.md), [контракты коллекции](VK-COLLECTION-CONTRACTS.md).
- [Сравнение с Meridius](MERIDIUS-STUDY.md) и [исследование Spotify](SPOTIFY-1.3-STUDY.md) объясняют происхождение идей. Состав следующих выпусков определяет [ROADMAP.md](ROADMAP.md).

## Как поддерживать карту

При добавлении или переносе модуля обновляйте его строку, точку вызова и связанные тесты. Пользовательское описание относится к [README](../README.md) и [заметкам выпуска](../releases/LATEST.md). Результаты реальных проверок и их границы фиксируются в [VALIDATION.md](VALIDATION.md), планы — в [ROADMAP.md](ROADMAP.md).
