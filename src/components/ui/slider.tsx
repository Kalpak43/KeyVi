"use client"

import * as React from "react"
import {
  Slider as SliderPrimitive,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/react/slider"
import { cn } from "cn"

type SliderProps = Omit<React.ComponentProps<typeof SliderPrimitive>, "className"> & { className?: string }

function Slider({ className, value, defaultValue, "aria-label": label, ...props }: SliderProps) {
  const current = value ?? defaultValue
  const thumbs = Array.isArray(current) ? current.length : 1
  return (
    <SliderPrimitive
      thumbAlignment="edge"
      value={value}
      defaultValue={defaultValue}
      aria-label={thumbs > 1 ? label : undefined}
      className={cn("data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full", className)}
      {...props}
    >
      <SliderControl className="relative flex w-full touch-none items-center py-1.5 select-none data-disabled:opacity-50 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-40 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col">
        <SliderTrack className="relative grow rounded-full bg-foreground/15 select-none data-[orientation=horizontal]:h-1 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1">
          <SliderIndicator className="rounded-full bg-primary select-none data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full" />
          {Array.from({ length: thumbs }, (_, index) => (
            <SliderThumb
              key={index}
              index={index}
              aria-label={thumbs === 1 ? label : undefined}
              className="block size-3.5 shrink-0 rounded-full border-2 border-background bg-primary shadow-sm ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-2 hover:ring-3 has-[:focus-visible]:ring-3 data-dragging:ring-3 data-disabled:pointer-events-none"
            />
          ))}
        </SliderTrack>
      </SliderControl>
    </SliderPrimitive>
  )
}

export { Slider }
