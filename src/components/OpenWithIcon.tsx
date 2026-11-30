import { IconAppWindow } from '@tabler/icons-react';

export function OpenWithIcon({ icon, size = 16 }: { icon?: string | null; size?: number }) {
  return icon ? (
    <img className="dd-open-with-image" src={icon} alt="" width={size} height={size} />
  ) : (
    <IconAppWindow size={size} aria-hidden />
  );
}
