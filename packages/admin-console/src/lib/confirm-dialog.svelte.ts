import { t } from './i18n.js';

export type ConfirmDialogVariant = 'danger' | 'warning' | 'info';

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmDialogVariant;
}

type ConfirmResolver = ((accepted: boolean) => void) | null;

export const confirmDialogState = $state<{
  open: boolean;
  hostMounted: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  variant: ConfirmDialogVariant;
}>({
  open: false,
  hostMounted: false,
  title: '',
  message: '',
  confirmText: '',
  cancelText: '',
  variant: 'danger',
});

let pendingResolver: ConfirmResolver = null;

export function registerConfirmDialogHost(mounted: boolean) {
  confirmDialogState.hostMounted = mounted;
  if (!mounted && pendingResolver) {
    const resolve = pendingResolver;
    pendingResolver = null;
    confirmDialogState.open = false;
    resolve(false);
  }
}

export function resolveConfirmDialog() {
  const resolve = pendingResolver;
  pendingResolver = null;
  confirmDialogState.open = false;
  resolve?.(true);
}

export function cancelConfirmDialog() {
  const resolve = pendingResolver;
  pendingResolver = null;
  confirmDialogState.open = false;
  resolve?.(false);
}

export function confirm(messageOrOptions: string | ConfirmDialogOptions): Promise<boolean> {
  const options: ConfirmDialogOptions =
    typeof messageOrOptions === 'string'
      ? { message: messageOrOptions }
      : messageOrOptions;

  if (!confirmDialogState.hostMounted || typeof globalThis.document === 'undefined') {
    if (typeof globalThis.confirm === 'function') {
      return Promise.resolve(Boolean(globalThis.confirm(options.message)));
    }
    return Promise.resolve(false);
  }

  if (pendingResolver) {
    const previous = pendingResolver;
    pendingResolver = null;
    previous(false);
  }

  confirmDialogState.title = options.title || t('confirm.defaultTitle');
  confirmDialogState.message = options.message;
  confirmDialogState.confirmText = options.confirmText || t('confirm.confirm');
  confirmDialogState.cancelText = options.cancelText || t('confirm.cancel');
  confirmDialogState.variant = options.variant || 'danger';
  confirmDialogState.open = true;

  return new Promise<boolean>((resolve) => {
    pendingResolver = resolve;
  });
}
