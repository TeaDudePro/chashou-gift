# CHASHOU — деплой на Cloudflare Pages (бесплатный тариф)

Проект переведён с Express + better-sqlite3 на **Cloudflare Pages Functions + Cloudflare D1**.
Страницы и изображения остаются статическими. Заказы, клики, партнёры и админ API работают через D1.
Внешние Node.js-серверы и платный Render-диск больше не нужны.

## Что сохранено
- Каталог и форма заказа.
- Реферальные ссылки `/?ref=код`, фиксация агента при заказе.
- Учёт переходов, заказов, статусов, оплат и партнёрской комиссии.
- Админ-панель `/admin`, API которой закрыт базовой HTTP-авторизацией.
- CSV-экспорт и уведомления Telegram (если задать секреты).

## Бесплатные ресурсы
Cloudflare Pages и D1 имеют бесплатные квоты/лимиты, которые Cloudflare может менять.
Для обычного небольшого сайта этого обычно достаточно. Бесплатный тариф не означает
неограниченное хранение или запросы — следите за лимитами в Cloudflare Dashboard.

## Самый простой способ публикации через GitHub

1. Распакуйте архив и загрузите **содержимое папки** в новый GitHub-репозиторий.
2. В Cloudflare Dashboard откройте **Workers & Pages → Create → Pages → Connect to Git**.
3. Выберите репозиторий.
4. Укажите:
   - Framework preset: `None`
   - Root directory: `/` (корень репозитория)
   - Build command: оставить пустым (это готовый статический сайт)
   - Build output directory: `public`
5. Если в настройках есть отдельное поле **Deploy command**, не используйте `npx wrangler deploy`. Для Pages используйте `npx wrangler pages deploy public --project-name=ИМЯ_ВАШЕГО_PAGES_ПРОЕКТА`. Имя должно точно совпадать с именем Pages-проекта в Cloudflare Dashboard.
   Если это стандартный Git-интегрированный Cloudflare Pages-проект без отдельного Deploy command, оставьте поле публикации пустым: Pages выполнит публикацию автоматически.
6. Создайте проект. Сайт опубликуется на домене `*.pages.dev`.

### Создайте базу D1

1. Cloudflare Dashboard → **Storage & databases → D1 SQL Database** → Create database.
2. Название: `chashou-db`.
3. Откройте базу → Console и выполните SQL из файла `migrations/0001_init.sql`.
4. Скопируйте Database ID.
5. В настройках Pages-проекта → Settings → Functions → D1 database bindings
   добавьте binding:
   - Variable name: `DB`
   - D1 database: `chashou-db`
7. Повторно запустите Deploy (или сделайте commit).

## Секреты и настройки

Pages → ваш проект → Settings → Variables and Secrets → Add.

Добавьте:
- `ADMIN_USER` = `admin` (или свой логин)
- `ADMIN_PASSWORD` = длинный уникальный пароль (**обязательно**)
- `COMMISSION_RATE` = `0.05`
- `ATTRIBUTION_DAYS` = `30`
- `ATTRIBUTION_MODEL` = `first`
- `TELEGRAM_BOT_TOKEN` = токен бота (необязательно, Secret)
- `TELEGRAM_CHAT_ID` = ID чата (необязательно)

После добавления переменных сделайте новый deployment. Пароль админки задавайте как Secret.
Админка: `https://ВАШ-ПРОЕКТ.pages.dev/admin`.

## Публикация через терминал (альтернатива)

Требуется Node.js 20+ и аккаунт Cloudflare:

```bash
npm install
npx wrangler login
npx wrangler d1 create chashou-db
```

Скопируйте `database_id` из вывода команды в `wrangler.toml`, затем:

```bash
npx wrangler d1 execute chashou-db --remote --file=./migrations/0001_init.sql
npx wrangler pages deploy public --project-name=chashou-gift
```

После этого в Dashboard обязательно привяжите D1 к Pages-проекту с именем binding `DB`.
Добавьте переменные и секреты из предыдущего раздела.

## Важно
- Не публикуйте `ADMIN_PASSWORD` и Telegram token в GitHub или `wrangler.toml`.
- Если вы создали D1 через Dashboard, примените SQL миграции один раз в D1 Console.
- Существующие заявки из SQLite в исходном архиве автоматически не переносятся.
  Если в старом Render-приложении уже есть заказы/агенты, их нужно отдельно экспортировать
  и импортировать в D1 перед переключением домена.
- Проверяйте уведомления Telegram тестовой заявкой после настройки токена и chat ID.
- `render.yaml` и старый Express сервер в Cloudflare-сборку не включены: они больше не используются.
