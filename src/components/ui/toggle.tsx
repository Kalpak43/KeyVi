"use client"

import * as React from "react"
import {
  Toggle as TogglePrimitive,
  ToggleGroup as ToggleGroupPrimitive,
  ToggleIcon,
} from "@ui-sdk/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const toggleVariants = cva(
  "group/toggle inline-flex items-center justify-center gap-1 rounded-lg text-sm font-medium whitespace-nowrap transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-disabled:pointer-events-none data-disabled:opacity-50 data-pressed:bg-muted [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-input bg-transparent hover:bg-muted",
      },
      size: {
        default: "h-8 min-w-8 px-2.5",
        sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 min-w-9 px-2.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ToggleStyle = VariantProps<typeof toggleVariants>

const ToggleGroupContext = React.createContext<ToggleStyle & { joined: boolean }>({
  variant: "default",
  size: "default",
  joined: false,
})

function ToggleGroup({
  className,
  variant,
  size,
  joined = false,
  children,
  ...props
}: Omit<React.ComponentProps<typeof ToggleGroupPrimitive<string>>, "className" | "children"> & { children?: React.ReactNode } &
  ToggleStyle & { className?: string; joined?: boolean }) {
  return (
    <ToggleGroupPrimitive<string>
      data-joined={joined || undefined}
      className={cn(
        "group/toggle-group flex w-fit flex-row items-center gap-2 rounded-lg data-joined:gap-0 data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch",
        className
      )}
      {...props}
    >
      <ToggleGroupContext.Provider value={{ variant, size, joined }}>{children}</ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  )
}

function Toggle({
  className,
  variant,
  size,
  ...props
}: Omit<React.ComponentProps<typeof TogglePrimitive>, "className"> & ToggleStyle & { className?: string }) {
  const group = React.useContext(ToggleGroupContext)
  return (
    <TogglePrimitive
      className={cn(
        toggleVariants({ variant: group.variant ?? variant, size: group.size ?? size }),
        group.joined &&
          "shrink-0 rounded-none px-2 first:rounded-l-lg last:rounded-r-lg focus-visible:z-10 data-[variant=outline]:border-l-0 data-[variant=outline]:first:border-l",
        className
      )}
      data-variant={group.variant ?? variant ?? "default"}
      {...props}
    />
  )
}

export { Toggle, ToggleGroup, ToggleIcon, toggleVariants }
