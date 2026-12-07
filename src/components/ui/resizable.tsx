"use client"

import * as React from "react"
import {
  Resizable as ResizablePrimitive,
  ResizableHandle as ResizableHandlePrimitive,
  ResizablePanel,
} from "@ui-sdk/react/resizable"
import { cn } from "cn"

type Styled<C extends React.ElementType> = Omit<React.ComponentProps<C>, "className"> & { className?: string }

function Resizable({ className, ...props }: Styled<typeof ResizablePrimitive>) {
  return (
    <ResizablePrimitive
      className={cn("flex h-full w-full data-[orientation=vertical]:flex-col", className)}
      {...props}
    />
  )
}

function ResizableHandle({
  withHandle,
  className,
  ...props
}: Styled<typeof ResizableHandlePrimitive> & { withHandle?: boolean }) {
  return (
    <ResizableHandlePrimitive
      className={cn(
        "relative flex w-px items-center justify-center bg-border outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-1 after:-translate-x-1/2 focus-visible:ring-1 focus-visible:ring-ring data-hovering:bg-ring/60 data-dragging:bg-ring data-[orientation=vertical]:h-px data-[orientation=vertical]:w-full data-[orientation=vertical]:after:left-0 data-[orientation=vertical]:after:h-1 data-[orientation=vertical]:after:w-full data-[orientation=vertical]:after:translate-x-0 data-[orientation=vertical]:after:-translate-y-1/2 data-[orientation=vertical]:*:rotate-90",
        className
      )}
      {...props}
    >
      {withHandle && <div className="z-10 flex h-6 w-1 shrink-0 rounded-lg bg-border" />}
    </ResizableHandlePrimitive>
  )
}

export { Resizable, ResizableHandle, ResizablePanel }
