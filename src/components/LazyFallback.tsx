import { Center, Loader } from '@mantine/core';
import { useI18n, type MessageId } from '@/lib/i18n';

const messages = {
  loading: 'lazyFallback.loading',
} satisfies Record<string, MessageId>;

/**
 * Placeholder shown while a lazily loaded panel is being fetched.
 *
 * The Git viewer tabs and the file preview pull in large dependencies
 * (syntax grammars, diff rendering) that the window does not need
 * until the user actually opens them.
 */
export function LazyFallback({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <Center h="100%" py="xl">
      <Loader size="sm" color="indigo" aria-label={label ?? t(messages.loading)} />
    </Center>
  );
}
