export interface TelegramWebAppContext {
  initData?: string;
  initDataUnsafe?: {
    user?: {
      id?: number;
      first_name?: string;
      username?: string;
    };
  };
  ready?: () => void;
  expand?: () => void;
  close?: () => void;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppContext;
    };
  }
}

export function getTelegramWebApp(): TelegramWebAppContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return window.Telegram?.WebApp;
}

export function isLaunchedAsMiniApp(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('miniapp') === '1') {
    return true;
  }
  const initData = window.Telegram?.WebApp?.initData;
  return Boolean(initData && initData.length > 0);
}

export function getInitialMiniAppCategory(): string {
  if (typeof window === 'undefined') return 'all';
  const params = new URLSearchParams(window.location.search);
  return params.get('cat') || 'all';
}

export function getInitialMiniAppView(): 'catalog' | 'cart' {
  if (typeof window === 'undefined') return 'catalog';
  const params = new URLSearchParams(window.location.search);
  return params.get('view') === 'cart' ? 'cart' : 'catalog';
}
