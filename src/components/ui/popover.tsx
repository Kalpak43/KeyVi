"use client"

import * as React from "react"
import {
  Popover,
  PopoverClose,
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/react/popover"
import { cn } from "@/lib/utils"

type Styled<C extends React.ElementType> = Omit<React.ComponentProps<C>, "className"> & { className?: string }

/** A popover panel: flush content (sections bring their own padding and 1 px dividers), top layer, no portal. */
function PopoverContent({ className, align = "start", sideOffset = 6, ...props }: Styled<typeof PopoverContentPrimitive>) {
  return (
    <PopoverContentPrimitive
      align={align}
      sideOffset={sideOffset}
      className={cn(
        "z-50 max-h-(--available-height) w-80 max-w-[calc(100vw-1rem)] origin-(--transform-origin) overflow-y-auto bg-background/90 text-popover-foreground shadow-lg ring-1 ring-foreground/10 backdrop-blur outline-none transition-[opacity,scale] duration-100 data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 motion-reduce:transition-none",
        className
      )}
      {...props}
    />
  )
}

export { Popover, PopoverClose, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger }
