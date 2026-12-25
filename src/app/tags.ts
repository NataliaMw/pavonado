import type { Rect } from './layout'

export interface Control {
  rect: Rect
  label: string
  run: () => void
  text?: string
  tag?: Rect
  keysOnly?: boolean
  pressed?: boolean
  focus?: (on: boolean) => void
}

const place = (element: HTMLElement, rect: Rect) =>
  Object.assign(element.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` })

export function control({ rect, label, run, text, tag, keysOnly, pressed, focus }: Control): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.setAttribute('aria-label', label)
  if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed))
  place(button, rect)
  if (keysOnly) button.classList.add('keys-only')
  if (text) {
    const words = document.createElement('span')
    words.textContent = text
    if (tag) {
      words.className = 'chalk'
      Object.assign(words.style, {
        left: `${tag.x - rect.x}px`,
        top: `${tag.y - rect.y}px`,
        width: `${tag.w}px`,
      })
    } else button.classList.add('word')
    button.append(words)
  }
  button.addEventListener('click', run)
  if (focus) {
    button.addEventListener('focus', () => focus(true))
    button.addEventListener('pointerenter', () => focus(true))
    button.addEventListener('blur', () => focus(false))
  }
  return button
}
