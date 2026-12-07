"use client"

import * as React from "react"
import {
  Menu,
  MenuCheckboxItem as MenuCheckboxItemPrimitive,
  MenuContent as MenuContentPrimitive,
  MenuGroup,
  MenuGroupLabel as MenuGroupLabelPrimitive,
  MenuItem as MenuItemPrimitive,
  MenuItemIndicator,
  MenuSeparator as MenuSeparatorPrimitive,
  MenuShortcut as MenuShortcutPrimitive,
  MenuTrigger,
} from "@ui-sdk/react/menu"
import { cn } from "cn"

type Styled<C extends React.ElementType> = Omit<React.ComponentProps<C>, "className"> & { className?: string }

function MenuContent({
  className,
  align = "start",
  sideOffset = 4,
  ...props
}: Styled<typeof MenuContentPrimitive>) {
  return (
    <MenuContentPrimitive
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "z-50 max-h-(--available-height) min-w-32 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-none transition-[opacity,scale] duration-100 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

function MenuItem({ className, ...props }: Styled<typeof MenuItemPrimitive>) {
  return (
    <MenuItemPrimitive
      className={cn(
        "group/menu-item relative flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-1 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-destructive:text-destructive data-destructive:data-highlighted:bg-destructive/10 dark:data-destructive:data-highlighted:bg-destructive/20 data-disabled:pointer-events-none data-disabled:opacity-50 data-pending:cursor-wait [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function MenuCheckboxItem({ className, ...props }: Styled<typeof MenuCheckboxItemPrimitive>) {
  return (
    <MenuCheckboxItemPrimitive
      className={cn(
        "group/menu-item relative flex cursor-default items-center gap-2 rounded-md px-1.5 py-1.5 text-sm outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function MenuGroupLabel({ className, ...props }: Styled<typeof MenuGroupLabelPrimitive>) {
  return (
    <MenuGroupLabelPrimitive
      className={cn("px-1.5 py-1 text-xs font-medium text-muted-foreground", className)}
      {...props}
    />
  )
}

function MenuSeparator({ className, ...props }: Styled<typeof MenuSeparatorPrimitive>) {
  return <MenuSeparatorPrimitive className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />
}

function MenuShortcut({ className, ...props }: Styled<typeof MenuShortcutPrimitive>) {
  return (
    <MenuShortcutPrimitive
      className={cn(
        "ml-auto text-xs tracking-widest text-muted-foreground group-data-highlighted/menu-item:text-accent-foreground",
        className
      )}
      {...props}
    />
  )
}

export { Menu, MenuCheckboxItem, MenuContent, MenuGroup, MenuGroupLabel, MenuItem, MenuItemIndicator, MenuSeparator, MenuShortcut, MenuTrigger }
