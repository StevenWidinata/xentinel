import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { useT } from '../../i18n'
import './Controls.css'

/* ---------- Switch row: label and hint on the left, a switch on the right ---------- */

interface SwitchRowProps {
  label: string
  hint?: string
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
}

export function SwitchRow({ label, hint, checked, onChange, disabled }: SwitchRowProps) {
  const id = useId()
  return (
    <div className="ctl-row" data-disabled={disabled || undefined}>
      <div className="ctl-text">
        <span id={`${id}-l`} className="ctl-label">
          {label}
        </span>
        {hint && (
          <span id={`${id}-h`} className="ctl-hint">
            {hint}
          </span>
        )}
      </div>
      <button
        type="button"
        role="switch"
        className="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-l`}
        aria-describedby={hint ? `${id}-h` : undefined}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-thumb" />
      </button>
    </div>
  )
}

/* ---------- Slider row: a native range input with its value shown ---------- */

interface SliderRowProps {
  label: string
  hint?: string
  value: number
  onChange: (next: number) => void
  disabled?: boolean
  min?: number
  max?: number
  step?: number
}

export function SliderRow({ label, hint, value, onChange, disabled, min = 0, max = 100, step = 5 }: SliderRowProps) {
  const id = useId()
  const fill = ((value - min) / (max - min)) * 100
  return (
    <div className="ctl-row ctl-row-slider" data-disabled={disabled || undefined}>
      <div className="ctl-text">
        <label htmlFor={id} className="ctl-label">
          {label}
        </label>
        {hint && (
          <span id={`${id}-h`} className="ctl-hint">
            {hint}
          </span>
        )}
      </div>
      <div className="slider">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          aria-describedby={hint ? `${id}-h` : undefined}
          style={{ '--fill': `${fill}%` } as React.CSSProperties}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <output htmlFor={id} className="slider-value">
          {value}
        </output>
      </div>
    </div>
  )
}

/* ---------- Choice: one of several options, as native radios ---------- */

export interface ChoiceOption<V extends string> {
  value: V
  label: string
  hint?: string
  icon?: ReactNode
  disabled?: boolean
}

interface ChoiceProps<V extends string> {
  legend: string
  hint?: string
  value: V
  options: ChoiceOption<V>[]
  onChange: (next: V) => void
  variant?: 'segmented' | 'cards'
  hideLegend?: boolean
}

export function Choice<V extends string>({
  legend,
  hint,
  value,
  options,
  onChange,
  variant = 'segmented',
  hideLegend,
}: ChoiceProps<V>) {
  const name = useId()
  return (
    <fieldset className="choice" data-variant={variant}>
      <legend className={hideLegend ? 'visually-hidden' : 'ctl-label'}>{legend}</legend>
      {hint && <p className="ctl-hint choice-hint">{hint}</p>}
      <div className="choice-options">
        {options.map((o) => (
          <label key={o.value} className="choice-option" data-disabled={o.disabled || undefined}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            {o.icon && <span className="choice-icon">{o.icon}</span>}
            <span className="choice-text">
              <span className="choice-label">{o.label}</span>
              {o.hint && variant === 'cards' && <span className="choice-sub">{o.hint}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export interface ToggleOption<V extends string> {
  value: V
  /** What shows big on the key, such as a sign, or a small drawing in the current colour */
  mark: ReactNode
  label: string
  /** A colour for the mark while the key is on */
  tone?: string
  disabled?: boolean
}

interface TogglesProps<V extends string> {
  legend: string
  hint?: string
  value: readonly V[]
  options: ToggleOption<V>[]
  onChange: (next: V[]) => void
}

/** A row of keys that each switch on or off, for picking any mix */
export function Toggles<V extends string>({ legend, hint, value, options, onChange }: TogglesProps<V>) {
  const hintId = useId()
  return (
    <fieldset className="choice toggles" aria-describedby={hint ? hintId : undefined}>
      <legend className="ctl-label">{legend}</legend>
      {hint && (
        <p id={hintId} className="ctl-hint choice-hint">
          {hint}
        </p>
      )}
      <div className="choice-options">
        {options.map((o) => {
          const on = value.includes(o.value)
          return (
            <label
              key={o.value}
              className="choice-option toggle-key"
              data-disabled={o.disabled || undefined}
              style={o.tone ? ({ '--key-tone': o.tone } as CSSProperties) : undefined}
            >
              <input
                type="checkbox"
                checked={on}
                disabled={o.disabled}
                onChange={() => onChange(on ? value.filter((v) => v !== o.value) : options.map((x) => x.value).filter((v) => v === o.value || value.includes(v)))}
              />
              <span className="toggle-mark" aria-hidden="true" translate="no">
                {o.mark}
              </span>
              <span className="toggle-label">{o.label}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}

/* ---------- Dialog: native <dialog>, so focus trapping and Escape come for free ---------- */

interface DialogProps {
  open: boolean
  onClose: () => void
  title: string
  children?: ReactNode
  actions?: ReactNode
  size?: 'sm' | 'md'
}

export function Dialog({ open, onClose, title, children, actions, size = 'sm' }: DialogProps) {
  const t = useT()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // Land on the safe or expected action instead of the close button
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      className="dialog"
      data-size={size}
      aria-labelledby={`${id}-t`}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        // A click on the backdrop closes it
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="dialog-inner">
        <div className="dialog-head">
          <h2 id={`${id}-t`}>{title}</h2>
          <button type="button" className="dialog-x" aria-label={t('common.close')} onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        {children && <div className="dialog-body">{children}</div>}
        {actions && <div className="dialog-actions">{actions}</div>}
      </div>
    </dialog>
  )
}

export function Keycap({ children }: { children: ReactNode }) {
  return <kbd className="keycap">{children}</kbd>
}
