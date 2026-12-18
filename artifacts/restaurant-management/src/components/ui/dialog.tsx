import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Info, X } from "lucide-react"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"

import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogDescriptionContext = React.createContext<
  (descriptionId: string) => () => void
>(() => () => {})

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80  data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => {
  const [descriptionIds, setDescriptionIds] = React.useState<string[]>([])
  const registerDescription = React.useCallback((descriptionId: string) => {
    setDescriptionIds((current) =>
      current.includes(descriptionId) ? current : [...current, descriptionId]
    )
    return () =>
      setDescriptionIds((current) =>
        current.filter((currentId) => currentId !== descriptionId)
      )
  }, [])

  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogDescriptionContext.Provider value={registerDescription}>
        <DialogPrimitive.Content
          ref={ref}
          className={cn(
            "fixed left-[50%] top-[50%] z-50 grid h-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] min-w-0 max-w-lg translate-x-[-50%] translate-y-[-50%] gap-3 overflow-y-auto overscroll-contain border bg-background p-5 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
            className
          )}
          aria-describedby={
            props["aria-describedby"] ?? (descriptionIds.join(" ") || undefined)
          }
          {...props}
        >
          {children}
          <DialogPrimitive.Close className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
            <X className="h-4 w-4" />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogDescriptionContext.Provider>
    </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-dialog-header
    className={cn(
      "flex min-w-0 flex-col space-y-1 pr-8 text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    data-dialog-title
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

type DialogDescriptionProps = React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description> & {
  info?: boolean
}

function DialogInfoTip({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  const [pinned, setPinned] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  const closeTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const keyboardNavigation = React.useRef(false)
  const contentId = React.useId()

  const clearCloseTimer = () => {
    if (closeTimer.current) {
      clearTimeout(closeTimer.current)
      closeTimer.current = null
    }
  }

  const openTip = () => {
    clearCloseTimer()
    setOpen(true)
  }

  const closeTipSoon = () => {
    if (pinned) return
    clearCloseTimer()
    closeTimer.current = setTimeout(() => setOpen(false), 150)
  }

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") keyboardNavigation.current = true
    }
    const handlePointerDown = () => {
      keyboardNavigation.current = false
    }
    document.addEventListener("keydown", handleKeyDown, true)
    document.addEventListener("pointerdown", handlePointerDown, true)

    return () => {
      document.removeEventListener("keydown", handleKeyDown, true)
      document.removeEventListener("pointerdown", handlePointerDown, true)
      clearCloseTimer()
    }
  }, [])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) setPinned(false)
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="More information"
          aria-controls={contentId}
          aria-expanded={open}
          onPointerEnter={openTip}
          onPointerLeave={() => !focused && closeTipSoon()}
          onPointerDown={() => {
            keyboardNavigation.current = false
            setFocused(false)
          }}
          onFocus={() => {
            if (keyboardNavigation.current) {
              setFocused(true)
              openTip()
            }
          }}
          onBlur={() => {
            setFocused(false)
            closeTipSoon()
          }}
          onClick={(event) => {
            event.preventDefault()
            clearCloseTimer()
            setPinned((current) => {
              const nextPinned = !current
              setOpen(nextPinned)
              return nextPinned
            })
          }}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info aria-hidden="true" className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        id={contentId}
        aria-label="More information"
        align="start"
        sideOffset={6}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={openTip}
        onPointerLeave={() => !focused && closeTipSoon()}
        className="max-h-[calc(100dvh-2rem)] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain text-sm leading-relaxed"
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  DialogDescriptionProps
>(({ className, children, info = false, id, ...props }, ref) => {
  const generatedId = React.useId()
  const descriptionId = id ?? generatedId
  const registerDescription = React.useContext(DialogDescriptionContext)

  React.useEffect(
    () => registerDescription(descriptionId),
    [descriptionId, registerDescription]
  )

  return info ? (
    <div
      className={cn("inline-flex min-w-0 items-center", className)}
      data-dialog-info
    >
      <DialogPrimitive.Description
        ref={ref}
        id={descriptionId}
        className="sr-only"
        {...props}
      >
        {children}
      </DialogPrimitive.Description>
      <DialogInfoTip>{children}</DialogInfoTip>
    </div>
  ) : (
    <DialogPrimitive.Description
      ref={ref}
      id={descriptionId}
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    >
      {children}
    </DialogPrimitive.Description>
  )
})
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
