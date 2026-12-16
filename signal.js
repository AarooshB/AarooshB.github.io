const canvas = document.querySelector('#signal')
const ctx = canvas.getContext('2d')
const portrait = document.querySelector('.portrait')
const projects = [...document.querySelectorAll('.project')]
const notes = document.querySelector('#project-notes')
const papers = document.querySelector('#papers')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const {sin, cos, PI, exp} = Math
const clamp = (n, low, high) => Math.min(high, Math.max(low, n))

let width, height, size, samples, frame, lastFrame
let phase = 0
let targetPhase = 0
let active = 0
const mix = [1, ...projects.map(() => 0)]
const pointer = {x: 0, y: 0, tx: 0, ty: 0}
const holds = new Map()
const ripples = []

function reading() {
  return notes.open || papers.matches(':popover-open')
}

function select(index) {
  active = index
  update()
}

function pluck(x, amplitude) {
  if (reduced.matches) return
  // Leave the wave in a new shape after a tap, as in the original signal.
  targetPhase += .63
  // Limit the number of overlapping ripples during rapid tapping.
  if (ripples.length === 8) ripples.shift()
  ripples.push({x, amplitude, start: performance.now()})
  update()
}

// Positions are relative to the two ends of the string (-1 and 1).
// A pluck splits into two pulses. Each inverts as it reflects off a fixed end.
function pulsesAt(now) {
  const pulses = []
  for (let i = ripples.length - 1; i >= 0; i--) {
    const ripple = ripples[i]
    const age = Math.max(0, (now - ripple.start) / 1000)
    if (age >= 1.65) {
      ripples.splice(i, 1)
      continue
    }
    const strength = exp(-2.35 * age)
    for (const direction of [-1, 1]) {
      const distance = ripple.x + direction * age * 2.35
      const span = Math.floor((distance + 1) / 2)
      const sign = span % 2 === 0 ? 1 : -1
      const x = sign * (distance - span * 2)
      pulses.push({x, strength, amplitude: sign * ripple.amplitude * strength * .5})
    }
  }
  return pulses
}

// Only compute the point-by-point geometry once per resize.
function resize() {
  const dpr = Math.min(2, devicePixelRatio)
  width = canvas.clientWidth
  height = canvas.clientHeight
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  size = Math.min(width * (width < 660 ? .53 : .46), height * 3.8)
  const count = Math.max(2, Math.round(size / 1.55))
  samples = Array.from({length: count + 1}, (_, j) => {
    const x = j / count * 2 - 1
    const t = PI * x
    const edge = (1 - x*x) ** 1.6
    const envelope = edge * (.25 + 1.25 * sin(t)**2)
    const arch = Math.abs(sin(3*t))
    const spike = exp(-(((Math.abs(x)-.46)*17)**2)) - .45*exp(-(((Math.abs(x)-.54)*23)**2))
    return {x, t, edge, envelope, arch, spike, px: width/2 + x*size}
  })
  update()
}
new ResizeObserver(resize).observe(canvas)

function wave(now) {
  ctx.clearRect(0, 0, width, height)
  const narrow = width < 660
  const count = narrow ? 20 : 36
  const angle = pointer.x * 1.7 + phase
  // Match each shape to its project even when the grid gets reordered.
  const weights = {}
  projects.forEach((button, i) => weights[button.dataset.project] = mix[i+1])
  const pulses = pulsesAt(now)
  const radius = Math.max(.14, 28 / size)
  for (const s of samples) {
    const {x, t, edge} = s
    // Squeeze the bundle into a single point under a fingertip. Multiple
    // touches can pin different parts of the same wave.
    let bend = edge * (.24 * pointer.y * cos(t*1.5-pointer.x*2) + .045 * sin(t*4+angle))
    let spread = s.envelope
    for (const p of pulses) {
      const d = (x - p.x) / radius
      if (Math.abs(d) > 2.5) continue
      const weight = exp(-d*d)
      bend += p.amplitude * weight * cos(2.4*d)
      spread *= 1 - .36 * weight * p.strength
    }
    for (const hold of holds.values()) {
      const d = (x - hold.x) / radius
      const pull = exp(-.65*d*d)
      bend += (hold.y - bend) * pull
      spread *= 1 - pull
    }
    s.bend = bend
    s.spread = spread
  }

  ctx.strokeStyle = '#1746d5'
  ctx.globalAlpha = narrow ? .65 : .78
  ctx.lineWidth = narrow ? .78 : Math.max(.8, height * .0038)
  for (let i = 0; i < count; i++) {
    const k = i/(count-1)*2-1
    const twist = k*PI*.85
    ctx.beginPath()
    for (const s of samples) {
      const {x, t, arch, spike} = s
      const v = t*2.2 + angle
      // The Bruin trace echoes the rings in the centre of the paw.
      let y = 0
      if (mix[0]) y += mix[0] * (.6*sin(v+twist*x*1.7)+.39*sin(t*3.1-twist+angle))
      if (weights.alertgym) y += weights.alertgym * (.86*cos(v*2.15+twist)+.2*k)
      if (weights.along) y += weights.along * (.55*sin(v*1.3+twist*.38)+.48*k)
      if (weights.bruin) y += weights.bruin * (.84*k*cos((Math.abs(t)-1.42)*3.5)+.21*sin(5*t+angle+twist))
      if (weights.stanford) y += weights.stanford * ((arch*1.45-.55)*cos(twist*.67)+.29*k)
      if (weights.speakeeg) y += weights.speakeeg * (spike*.82+.22*sin(v*4+twist)+.15*k)
      // Vary the amplitude in short bursts like syllables in a speech recording.
      if (weights.ser) y += weights.ser * (.2 + .8*sin(4*t+angle)**2) * (.85*sin(13*t+twist+angle)+.18*k)
      const value = s.spread*y + s.bend
      // Compress only the peaks that would otherwise clip the canvas.
      const limit = Math.abs(value) - 1
      const dy = limit <= 0 ? value : Math.sign(value)*(1 + .22*Math.tanh(limit/.22))
      const py = height*(.5+.404*dy)
      if (i === count/2) s.mid = py
      ctx.lineTo(s.px, py)
    }
    ctx.stroke()
  }

  // Two little pixel glints follow the centre strand away from each pluck.
  ctx.fillStyle = '#1545d3'
  for (const pulse of pulses) {
    const s = samples[Math.round((pulse.x + 1) * .5 * (samples.length - 1))]
    const r = narrow ? 2 : 3
    ctx.globalAlpha = Math.min(1, pulse.strength * 2)
    ctx.fillRect(s.px - 1.5*r, s.mid - .5*r, 3*r, r)
    ctx.fillRect(s.px - .5*r, s.mid - 1.5*r, r, 3*r)
  }
  for (const hold of holds.values()) {
    ctx.globalAlpha = 1
    ctx.fillRect(width/2 + hold.x*size - 3, height*(.5 + .404*hold.y) - 3, 6, 6)
  }
  ctx.globalAlpha = 1
}

function animate(now) {
  frame = 0
  if (!samples) return
  let moving = false
  const step = Math.min(3, (now - lastFrame) / (1000/60)) || 1
  lastFrame = now
  function approach(a, b, speed) {
    if (reduced.matches || Math.abs(a-b) < .001) return b
    moving = true
    return a + (b-a) * (1 - (1-speed)**step)
  }
  pointer.x = approach(pointer.x, pointer.tx, .12)
  pointer.y = approach(pointer.y, pointer.ty, .12)
  phase = approach(phase, targetPhase, .085)
  mix.forEach((value,i) => mix[i] = approach(value, Number(i === active), .13))
  wave(now)
  if (moving || ripples.length) update()
}
function update() {
  if (!frame) frame = requestAnimationFrame(animate)
}

function point(event) {
  const rect = canvas.getBoundingClientRect()
  return {
    x: clamp((event.clientX - rect.left - width/2) / size, -.98, .98),
    y: clamp((event.clientY - rect.top - height/2) / (height*.404), -1.08, 1.08)
  }
}
function centre() {
  pointer.tx = pointer.ty = 0
  update()
}
function resetWave() {
  holds.clear()
  ripples.length = 0
  targetPhase = 0
  centre()
  select(0)
}
window.addEventListener('pointermove', event => {
  if (reading() || reduced.matches) return
  if (holds.has(event.pointerId)) {
    holds.set(event.pointerId, point(event))
  } else if (event.pointerType === 'touch') {
    return
  } else {
    const rect = canvas.getBoundingClientRect()
    pointer.tx = (event.clientX / width - .5)*2
    pointer.ty = clamp((event.clientY - rect.top)/height*2-1, -1, 1)
  }
  update()
})
document.documentElement.addEventListener('pointerleave', centre)
canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return
  if (reduced.matches) {
    select((active + 1) % mix.length)
    return
  }
  canvas.setPointerCapture(event.pointerId)
  holds.set(event.pointerId, point(event))
  update()
})
canvas.addEventListener('pointerup', event => {
  if (!holds.delete(event.pointerId)) return
  const {x, y} = point(event)
  // Even a light tap in the middle of the string should resonate.
  const amplitude = Math.sign(y || -1) * Math.max(.65, Math.abs(y))
  pluck(x, amplitude)
})
canvas.addEventListener('lostpointercapture', event => {
  if (holds.delete(event.pointerId)) update()
})
canvas.addEventListener('keydown', event => {
  if (event.key === 'Escape') return resetWave()
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault()
    const direction = event.key === 'ArrowLeft' ? -1 : 1
    select((active + direction + mix.length) % mix.length)
  }
  if (event.key === ' ' || event.key === 'Enter') {
    event.preventDefault()
    if (!event.repeat) canvas.click()
  }
})
canvas.addEventListener('click', event => {
  // Keyboard and assistive technology activations have no pointer coordinates.
  if (event.detail !== 0) return
  if (reduced.matches) select((active + 1) % mix.length)
  else pluck(active % 2 ? .48 : -.48, -1)
})
canvas.addEventListener('blur', () => {
  if (!holds.size && !reading()) select(0)
})

function restore() {
  if (reading()) return
  const selected = projects.findIndex(p => p.matches(':focus-visible,:hover'))
  select(selected + 1)
}

const title = document.querySelector('#project-title')
projects.forEach((button, i) => {
  const id = button.dataset.project
  button.addEventListener('pointerenter', () => select(i+1))
  button.addEventListener('pointerleave', restore)
  button.addEventListener('focus', () => select(i+1))
  button.addEventListener('blur', () => requestAnimationFrame(restore))
  button.addEventListener('click', () => {
    reset()
    select(i+1)
    for (const article of notes.querySelectorAll('article')) article.hidden = article.id !== id
    title.dataset.project = id
    title.replaceChildren(button.querySelector('.sprite').cloneNode(), button.querySelector('strong').textContent)
    notes.showModal()
    notes.scrollTop = 0
  })
})
notes.querySelector('.close').addEventListener('click', () => notes.close())
notes.addEventListener('click', event => {
  if (event.target === notes) notes.close()
})
notes.addEventListener('close', restore)
reduced.addEventListener('change', resetWave)

// A small keep-up game. Only run the physics while the ball is in play.
const ball=document.querySelector('.ball')
const score=document.querySelector('.score')
let game, start, hits=0, timeout, ready=false
function juggle(stamp){
  const t=Math.max(0,(stamp-start)/860)
  const rise=Math.min(height*.43,Math.max(20,canvas.getBoundingClientRect().top*.67))
  const contact=.125*height-ball.clientWidth
  const y=contact+4*rise*t*(t-1)
  const x=sin(t*PI)*height*.15*(hits%2===0?-1:1)
  ball.style.transform='translate('+x+'px,'+y+'px) rotate('+t*360+'deg)'
  if(t>=1 && ready) kick(stamp)
  else if(t<1.04) game=requestAnimationFrame(juggle)
  else reset()
}
function reset(){
  cancelAnimationFrame(game)
  ball.classList.remove('playing')
  ball.removeAttribute('style')
  score.textContent=''
  portrait.setAttribute('aria-label','Juggle a soccer ball')
  hits=0
  ready=false
}
function kick(stamp){
  ready=false
  start=stamp
  hits++
  portrait.setAttribute('aria-label','Keep the ball up')
  score.textContent='×'+hits
  ball.classList.add('playing')
  ball.style.visibility='visible'
  game=requestAnimationFrame(juggle)
  pluck(0, hits % 2 ? -1.15 : 1.15)
}
portrait.addEventListener('click',()=>{
  if(reduced.matches){
    score.textContent='⚽'
    clearTimeout(timeout)
    timeout=setTimeout(reset,1500)
    return
  }
  const now=performance.now()
  if(!hits) kick(now)
  else if(now-start>350) ready=true
})
reduced.addEventListener('change',reset)
