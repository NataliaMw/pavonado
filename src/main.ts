import '@fontsource/overpass/latin-800.css'
import './style.css'
import { App } from './app/app'

async function start(): Promise<void> {
  await document.fonts.load('800 16px Overpass').catch(() => undefined)
  new App(
    document.querySelector<HTMLCanvasElement>('#bench')!,
    document.querySelector<HTMLElement>('#tags')!,
    document.querySelector<HTMLElement>('#status')!,
    document.querySelector<HTMLElement>('#note')!,
  )
}

void start()
