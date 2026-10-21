import en from '../locale/en.json' with { type: 'json' };
import zh from '../locale/zh.json' with { type: 'json' };

export const LOCALE = 'desktopHostSwitcher';
export const dictionaries = { en: en.ui, zh: zh.ui };
export const translate = (locale = 'zh') => key => dictionaries[locale]?.[key] ?? dictionaries.en[key] ?? key;
