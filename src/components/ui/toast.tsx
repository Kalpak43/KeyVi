"use client"

import * as React from "react"
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  toast,
} from "@ui-sdk/react/toast"
import { cn } from "cn"
import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from "lucide-react"

const ICONS: Record<string, React.ReactNode> = {
  success: <CircleCheckIcon className="size-4 text-emerald-600 dark:text-emerald-400" />,
  info: <InfoIcon className="size-4 text-sky-600 dark:text-sky-400" />,
  warning: <TriangleAlertIcon className="size-4 text-amber-600 dark:text-amber-400" />,
  error: <OctagonXIcon className="size-4 text-destructive" />,
  loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
}

function Toaster({ className, ...props }: Omit<React.ComponentProps<typeof ToastRegion>, "className" | "children"> & { className?: string }) {
  return (
    <ToastRegion
      side="bottom"
      align="end"
      maxVisible={4}
      expanded
      className={cn(
        "fixed z-[100] w-[min(100vw,22rem)] p-4 outline-none *:data-[slot=toast-list]:flex *:data-[slot=toast-list]:flex-col-reverse *:data-[slot=toast-list]:gap-2data-[side=bottom]:bottom-0 data-[side=top]:top-0 data-[align=end]:right-0 data-[align=start]:left-0 data-[align=center]:left-1/2 data-[align=center]:-translate-x-1/2",
        className
      )}
      {...props}
    >
      {(item) => (
        <Toast
          className={cn(
            "group/toast flex items-start gap-2.5 rounded-lg border bg-popover p-3 pr-8 text-sm text-popover-foreground shadow-lg transition-[opacity,translate] duration-200 data-starting-style:translate-y-2 data-starting-style:opacity-0 data-ending-style:opacity-0 motion-reduce:transition-none",
            "data-[type=error]:border-destructive/30 data-[type=error]:bg-[color-mix(in_oklch,var(--popover),var(--destructive)_6%)] data-[type=success]:border-emerald-500/30"
          )}
        >
          {item.type && ICONS[item.type] && <span className="mt-0.5 shrink-0">{ICONS[item.type]}</span>}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <ToastTitle className="font-medium break-words" />
            <ToastDescription className="text-muted-foreground empty:hidden" />
            {item.action && <ToastAction className="mt-1.5 w-fit btn-primary border px-2 py-1 text-xs font-medium" />}
          </div>
          {item.dismissible !== false && (
            <ToastClose
              aria-label="Dismiss"
              className="absolute top-2 right-2 rounded-md p-1 text-muted-foreground opacity-0 transition-opacity group-hover/toast:opacity-100 hover:text-foreground focus-visible:opacity-100"
            >
              <XIcon className="size-3.5" />
            </ToastClose>
          )}
        </Toast>
      )}
    </ToastRegion>
  )
}

export { Toaster, toast }
