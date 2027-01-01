'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { changeTheme } from '@/lib/theme-transition';
import { useEffect, useState } from 'react';
import { DropdownMenu, IconButton } from '@/components/ui';

export function ThemeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const Icon = !mounted ? Sun : resolvedTheme === 'dark' ? Moon : Sun;
  const mark = (t: string) => (theme === t ? ' (current)' : '');
  return (
    <DropdownMenu
      trigger={
        <IconButton label="Change theme">
          <Icon className="size-4" aria-hidden />
        </IconButton>
      }
      entries={[
        { key: 'light', label: `Light${mark('light')}`, icon: <Sun />, onSelect: () => changeTheme(() => setTheme('light')) },
        { key: 'dark', label: `Dark${mark('dark')}`, icon: <Moon />, onSelect: () => changeTheme(() => setTheme('dark')) },
        { key: 'system', label: `System${mark('system')}`, icon: <Monitor />, onSelect: () => changeTheme(() => setTheme('system')) },
      ]}
    />
  );
}
