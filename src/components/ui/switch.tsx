"use client"

import * as React from "react"
import { Switch as SwitchPrimitive, SwitchThumb } from "@ui-sdk/react/switch"
import { cn } from "@/lib/utils"

type SwitchProps = Omit<React.ComponentProps<typeof SwitchPrimitive>, "className"> & { className?: string }

/** An on/off switch: a 32×18 track, gold when on, with a square thumb that slides. */
function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive
      className={cn(
        "relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center border border-foreground/20 bg-foreground/10 p-px outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring data-[checked]:border-primary data-[checked]:bg-primary data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchThumb className="block size-3.5 bg-background shadow-xs transition-[translate] duration-150 data-[checked]:translate-x-3.5 motion-reduce:transition-none" />
    </SwitchPrimitive>
  )
}

export { Switch }
