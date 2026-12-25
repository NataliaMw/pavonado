interface Voices {
  context: AudioContext
  hiss: GainNode
  tone: BiquadFilterNode
  sizzle: GainNode
}

export class Sound {
  private voices: Voices | null = null
  muted = true

  toggle(): void {
    this.muted = !this.muted
    if (!this.muted && !this.voices) this.voices = build()
    if (!this.voices) return
    void this.voices.context[this.muted ? 'suspend' : 'resume']()
  }

  torch(pressure: number, stretch: number): void {
    const v = this.active()
    if (!v) return
    v.hiss.gain.setTargetAtTime(pressure * 0.11, v.context.currentTime, 0.04)
    v.tone.frequency.setTargetAtTime(2600 + Math.min(stretch, 120) * 18, v.context.currentTime, 0.05)
  }

  quench(intensity: number): void {
    const v = this.active()
    if (!v) return
    const crackle = intensity * (0.12 + Math.random() * 0.2)
    v.sizzle.gain.setTargetAtTime(crackle, v.context.currentTime, 0.02)
  }

  ring(): void {
    const v = this.active()
    if (!v) return
    const now = v.context.currentTime
    ;[1, 2.76, 5.4, 8.93].forEach((partial, i) => {
      const oscillator = v.context.createOscillator()
      const gain = v.context.createGain()
      oscillator.frequency.value = 523 * partial
      gain.gain.setValueAtTime(0.14 / (i + 1), now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.6 / (i + 1))
      oscillator.connect(gain).connect(v.context.destination)
      oscillator.start(now)
      oscillator.stop(now + 2.7)
    })
  }

  private active(): Voices | null {
    return this.muted ? null : this.voices
  }
}

function build(): Voices {
  const context = new AudioContext()
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const noise = () => {
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.start()
    return source
  }
  const channel = (type: BiquadFilterType, frequency: number) => {
    const filter = context.createBiquadFilter()
    filter.type = type
    filter.frequency.value = frequency
    const gain = context.createGain()
    gain.gain.value = 0
    noise().connect(filter).connect(gain).connect(context.destination)
    return { filter, gain }
  }
  const hiss = channel('bandpass', 3200)
  const sizzle = channel('highpass', 5200)
  return { context, hiss: hiss.gain, tone: hiss.filter, sizzle: sizzle.gain }
}
