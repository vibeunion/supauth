import { confirmDialog } from '@svadmin/ui';
import { t } from './i18n.js';

export type ConfirmDialogVariant = 'danger' | 'warning' | 'info';

export interface ConfirmDialogOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmDialogVariant;
}

export const confirmDialogState = $state<{
  hostMounted: boolean;
}>({
  hostMounted: false,
});

export function registerConfirmDialogHost(mounted: boolean) {
  confirmDialogState.hostMounted = mounted;
  if (!mounted) {
    confirmDialog.clear();
  }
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

  return confirmDialog({
    title: options.title || t('confirm.defaultTitle'),
    message: options.message,
    confirmText: options.confirmText || t('confirm.confirm'),
    cancelText: options.cancelText || t('confirm.cancel'),
    variant: options.variant || 'danger',
  });
}
