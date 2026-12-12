/// <reference types="vite/client" />

const configuredUrl = import.meta.env.VITE_TELEGRAM_BOT_URL?.trim();
export const telegramBotUrl = /^https:\/\/t\.me\/[a-zA-Z0-9_]{1,32}\/?$/.test(configuredUrl ?? "")
  ? configuredUrl
  : undefined;
