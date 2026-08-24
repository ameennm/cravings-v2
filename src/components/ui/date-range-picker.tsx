import React from 'react'
import { Calendar as CalendarIcon } from 'lucide-react'
import { addDays, format, isAfter, isBefore } from 'date-fns'
import { DateRange } from 'react-day-picker'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { cn } from '@/lib/utils'

interface DateRangePickerProps {
  className?: string
  onUpdate: (range: { startDate: Date; endDate: Date }) => void
  initialDateFrom?: Date
  initialDateTo?: Date
  align?: 'start' | 'center' | 'end'
  /**
   * Open the calendar as soon as this mounts.
   *
   * For callers that render the picker only once a "Custom" range is chosen:
   * choosing Custom IS the request to pick dates, so making the user hit the
   * button afterwards is a second click for a decision they already made.
   * Mount-time only (Radix defaultOpen), so the popover stays uncontrolled and
   * closing it behaves exactly as before.
   */
  defaultOpen?: boolean
}

export function DateRangePicker({
  className,
  onUpdate,
  initialDateFrom = addDays(new Date(), -7),
  initialDateTo = new Date(),
  align = 'center',
  defaultOpen = false,
}: DateRangePickerProps) {
  const [dateRange, setDateRange] = React.useState<DateRange | undefined>({
    from: initialDateFrom,
    to: initialDateTo,
  })

  // Held in a ref, and NOT a dependency below.
  //
  // Depending on `onUpdate` directly is an infinite render loop for any caller
  // that passes an inline arrow: a new identity every render re-fires the
  // effect, the callback sets state in the parent, the parent re-renders, and
  // the arrow is new again. AdminV3Analytics did exactly that and the page died
  // with "Maximum update depth exceeded" the moment a custom range appeared.
  // Callers should not have to memoise a callback to avoid crashing a component.
  const onUpdateRef = React.useRef(onUpdate)
  React.useEffect(() => {
    onUpdateRef.current = onUpdate
  })

  // Emit only when the range VALUE changed. `dateRange` is a fresh object on
  // every pick, so identity alone would re-announce a range nobody changed —
  // which is the other half of the same loop when a parent stores what it
  // receives.
  const lastSentRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    const from = dateRange?.from
    const to = dateRange?.to
    if (!from || !to) return
    const key = `${from.getTime()}|${to.getTime()}`
    if (lastSentRef.current === key) return
    lastSentRef.current = key
    onUpdateRef.current({ startDate: from, endDate: to })
  }, [dateRange])

  return (
    <div className={cn('grid gap-2', className)}>
      <Popover defaultOpen={defaultOpen}>
        <PopoverTrigger asChild>
          <Button
            id="date"
            variant={'outline'}
            className={cn(
              'w-[300px] justify-start text-left font-normal',
              !dateRange && 'text-muted-foreground'
            )}
          >
            <CalendarIcon className="mr-2 h-4 w-4" />
            {dateRange?.from ? (
              dateRange.to ? (
                <>
                  {format(dateRange.from, 'LLL dd, y')} -{' '}
                  {format(dateRange.to, 'LLL dd, y')}
                </>
              ) : (
                format(dateRange.from, 'LLL dd, y')
              )
            ) : (
              <span>Pick a date range</span>
            )}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align={align}>
          <Calendar
            initialFocus
            mode="range"
            defaultMonth={dateRange?.from}
            selected={dateRange}
            onSelect={setDateRange}
            numberOfMonths={2}
            disabled={(date) =>
              isBefore(date, new Date('2000-01-01')) ||
              isAfter(date, new Date('2100-01-01'))
            }
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}