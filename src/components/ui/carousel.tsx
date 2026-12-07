"use client"

import * as React from "react"
import {
  Carousel,
  CarouselContent as CarouselContentPrimitive,
  CarouselItem as CarouselItemPrimitive,
  CarouselNext as CarouselNextPrimitive,
  CarouselPrevious as CarouselPreviousPrimitive,
  CarouselViewport as CarouselViewportPrimitive,
} from "@ui-sdk/react/carousel"
import { cn } from "cn"

type Styled<C extends React.ElementType> = Omit<React.ComponentProps<C>, "className"> & { className?: string }

function CarouselViewport({ className, ...props }: Styled<typeof CarouselViewportPrimitive>) {
  return <CarouselViewportPrimitive className={cn("min-w-0 flex-1 outline-none [scrollbar-width:none] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", className)} {...props} />
}

function CarouselContent({ className, ...props }: Styled<typeof CarouselContentPrimitive>) {
  return <CarouselContentPrimitive className={cn("flex", className)} {...props} />
}

function CarouselItem({ className, ...props }: Styled<typeof CarouselItemPrimitive>) {
  return <CarouselItemPrimitive className={cn("min-w-0 basis-full", className)} {...props} />
}

const step =
  "inline-flex size-10 shrink-0 items-center justify-center text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-disabled:opacity-30 data-disabled:hover:bg-transparent [&_svg]:size-5"

function CarouselPrevious({ className, ...props }: Styled<typeof CarouselPreviousPrimitive>) {
  return <CarouselPreviousPrimitive className={cn(step, className)} {...props} />
}

function CarouselNext({ className, ...props }: Styled<typeof CarouselNextPrimitive>) {
  return <CarouselNextPrimitive className={cn(step, className)} {...props} />
}

export { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, CarouselViewport }
