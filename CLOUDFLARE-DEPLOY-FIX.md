# Исправление текущей ошибки Cloudflare

В журнале сборки запускается `npx wrangler deploy`. Это команда для Workers, а не для Cloudflare Pages.

Для обычного Git-интегрированного Pages-проекта:
- Framework preset: None
- Root directory: `/`
- Build command: пусто
- Build output directory: `public`
- Deploy command: пусто, если Cloudflare сам выполняет Pages deployment.

Если ваш интерфейс Cloudflare требует отдельную Deploy command, используйте:

```bash
npx wrangler pages deploy public --project-name=ИМЯ_ВАШЕГО_PAGES_ПРОЕКТА
```

Подставьте точное имя проекта из Cloudflare Dashboard. Не оставляйте `npx wrangler deploy`.

## D1

Создайте D1 и привяжите его к Pages-проекту с Variable name `DB`. Выполните SQL из `migrations/0001_init.sql` в консоли этой базы. В `wrangler.toml` намеренно не прописан фиктивный database_id: binding задаётся в Dashboard.
