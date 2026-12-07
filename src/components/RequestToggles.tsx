'use client';

import { useMemo, useSyncExternalStore } from 'react';
import { CheckIcon, ChevronDownIcon, ClapperboardIcon, MicIcon, MusicIcon } from 'lucide-react';
import { Menu, MenuCheckboxItem, MenuContent, MenuGroup, MenuGroupLabel, MenuItemIndicator, MenuTrigger } from '@/components/ui/menu';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { DEFAULT_OPTIONS, type RequestOptions } from '@/lib/studio/types';

const KEY = 'request-options';
const EVENT = 'request-options-change';

function read(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
function subscribe(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(EVENT, cb);
  };
}

/** The composer toggles, remembered in this browser (a per-viewer convenience; the request carries the real value). */
export function useRequestOptions(): [RequestOptions, (o: RequestOptions) => void] {
  const raw = useSyncExternalStore(subscribe, read, () => '');
  const o = useMemo<RequestOptions>(() => {
    try {
      return { ...DEFAULT_OPTIONS, ...((raw ? JSON.parse(raw) : {}) as Partial<RequestOptions>) };
    } catch {
      return DEFAULT_OPTIONS;
    }
  }, [raw]);
  const set = (next: RequestOptions) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* no storage: the toggle cannot be remembered or changed in this browser */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [o, set];
}

const ITEMS: { key: keyof RequestOptions; label: string; hint: string; Icon: typeof MicIcon }[] = [
  { key: 'narration', label: 'Narration', hint: 'A spoken voice-over, line by line', Icon: MicIcon },
  { key: 'sound', label: 'Music & sound effects', hint: 'A music bed and effects on the beats', Icon: MusicIcon },
  { key: 'plan', label: 'Plan first', hint: 'A storyboard to approve before building', Icon: ClapperboardIcon },
];

/** One button with the request's options in a menu of checkboxes; the button shows the ones that are on. */
export function RequestToggles({ value, onChange, plan = true, disabled }: { value: RequestOptions; onChange: (o: RequestOptions) => void; plan?: boolean; disabled?: boolean }) {
  const items = ITEMS.filter((i) => plan || i.key !== 'plan');
  const on = items.filter((i) => value[i.key]);
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        aria-label={`Video options: ${on.length ? on.map((i) => i.label).join(', ') : 'none'}`}
        className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'gap-1.5 px-2 text-muted-foreground')}
      >
        {items.map(({ key, Icon }) => (
          <Icon key={key} className={cn('size-3.5', value[key] ? 'text-foreground' : 'opacity-35')} />
        ))}
        <ChevronDownIcon className="size-3.5" />
      </MenuTrigger>
      <MenuContent align="start" className="w-72">
        <MenuGroup>
          <MenuGroupLabel>Video options</MenuGroupLabel>
          {items.map(({ key, label, hint, Icon }) => (
            <MenuCheckboxItem key={key} value={key} checked={value[key]} onCheckedChange={(c: boolean) => onChange({ ...value, [key]: c })}>
              <Icon className="text-muted-foreground" />
              <span className="flex min-w-0 flex-col">
                <span>{label}</span>
                <span className="text-xs text-muted-foreground">{hint}</span>
              </span>
              <MenuItemIndicator keepMounted className="ml-auto flex size-4 items-center justify-center data-[unchecked]:invisible">
                <CheckIcon className="text-primary" />
              </MenuItemIndicator>
            </MenuCheckboxItem>
          ))}
        </MenuGroup>
      </MenuContent>
    </Menu>
  );
}
