let audioContext: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  if (audioContext) return audioContext

  const AudioCtor =
    window.AudioContext ??
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtor) return null

  audioContext = new AudioCtor()
  return audioContext
}

function bubble(
  context: AudioContext,
  start: number,
  base: number,
  peak: number,
  volume: number
): void {
  const oscillator = context.createOscillator()
  const gain = context.createGain()

  oscillator.type = 'sine'
  oscillator.frequency.setValueAtTime(base, start)
  oscillator.frequency.exponentialRampToValueAtTime(peak, start + 0.075)
  oscillator.frequency.exponentialRampToValueAtTime(base * 0.85, start + 0.17)

  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22)

  oscillator.connect(gain)
  gain.connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + 0.24)
}

export function playBubbleSound(step = 1): void {
  const context = getAudioContext()
  if (!context) return
  if (context.state === 'suspended') void context.resume()

  const now = context.currentTime + 0.005
  const base = 240 + Math.min(step, 5) * 55

  bubble(context, now, base, base * 2.15, 0.16)
  bubble(context, now + 0.055, base * 1.4, base * 2.8, 0.09)
}
