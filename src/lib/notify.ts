import { notifications } from '@mantine/notifications';
import { errorMessage } from '@/lib/ipc';

/**
 * Single place where failures turn into user-visible notifications.
 *
 * Every layer reports through this module so the wording, the timeout and the
 * colour stay consistent, and so no call site has to reach for the Mantine
 * notification API directly.
 */
export function reportError(title: string, error: unknown): void {
  notifications.show({
    title,
    message: errorMessage(error),
    color: 'red',
    autoClose: 7000,
  });
}

export function reportSuccess(title: string, message: string, autoClose = 2500): void {
  notifications.show({ title, message, color: 'teal', autoClose });
}
