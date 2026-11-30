import { Button, Center, Stack, Text, ThemeIcon } from '@mantine/core';
import type { ReactNode } from 'react';

export function EmptyState({
  icon,
  title,
  description,
  action,
  secondary,
  color = 'indigo',
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  action?: { label: string; onClick: () => void; icon?: ReactNode };
  secondary?: ReactNode;
  color?: string;
}) {
  return (
    <Center h="100%" w="100%" p="lg">
      <Stack align="center" gap={6} maw={400}>
        <ThemeIcon
          size={40}
          radius="md"
          variant="light"
          color={color}
          style={{ border: '1px solid var(--dd-border-soft, var(--mantine-color-default-border))' }}
        >
          {icon}
        </ThemeIcon>
        <Text fw={600} size="sm" ta="center">
          {title}
        </Text>
        {description && (
          <Text size="xs" c="dimmed" ta="center" lh={1.5}>
            {description}
          </Text>
        )}
        {action && (
          <Button size="xs" mt={4} leftSection={action.icon} onClick={action.onClick}>
            {action.label}
          </Button>
        )}
        {secondary}
      </Stack>
    </Center>
  );
}
