import * as THREE from 'three'

// Scene Photos (like Gran Turismo's Scapes): the car drawn into a real photograph. Each scene
// knows how its photo was taken (lens, tilt), where on the photo the car can stand, how the
// ground there leans (a banked turn), and where the sun was, so the car is lit and shadowed
// like the rest of the picture. Viewer.renderScape draws the car with its shadow and lays it
// over the photo.

const { degToRad } = THREE.MathUtils

export interface ScapeCamera {
  /** Vertical field of view of the photo, in degrees. */
  fov: number
  /** Degrees the camera points down (negative: up). */
  pitch: number
  /** Degrees the picture is turned clockwise (the horizon tilts down to the right). */
  roll: number
}

export interface ScapeSpot {
  /** Where the bottom middle of the car stands, as a fraction of the photo's width and height. */
  x: number
  y: number
  /** Meters from the camera to that point. */
  distance: number
  /** Which way the nose points, degrees clockwise from straight away from the camera, seen from above. */
  heading: number
  /** Degrees the ground there leans: it rises toward `bankToward`. */
  bank: number
  /** Direction the ground rises toward, degrees clockwise from straight away from the camera. */
  bankToward: number
}

export interface ScapeSun {
  /** Degrees clockwise from straight away from the camera, seen from above. */
  azimuth: number
  /** Degrees above the horizon. */
  elevation: number
}

export interface ScapeScene {
  id: string
  label: string
  hint: string
  /** The photo, bundled with the app. */
  image: string
  /** Photographer and license, shown with the picture. */
  credit: string
  camera: ScapeCamera
  spots: ScapeSpot[]
  sun: ScapeSun
  /** Exposure of the car against this photo, in stops. */
  exposure: number
  /** Darkness of the car's shadow on this photo's ground, 0 to 1. */
  shadow: number
  /** Softens the car to the photo's own sharpness: blur radius as a fraction of the picture height. */
  softness: number
}

/** Which of the model's own level axes points out of its nose. */
export type CarNose = '+x' | '-x' | '+z' | '-z'

/** The camera's orientation in the photo's world: y up, the camera at the origin looking along -z when level. */
export function scapeCameraQuaternion(cam: ScapeCamera): THREE.Quaternion {
  const e = new THREE.Euler(-degToRad(cam.pitch), 0, -degToRad(cam.roll), 'YXZ')
  return new THREE.Quaternion().setFromEuler(e)
}

/** A horizontal direction, degrees clockwise from the camera's forward (-z) seen from above. */
function horizontal(deg: number): THREE.Vector3 {
  const a = degToRad(deg)
  return new THREE.Vector3(Math.sin(a), 0, -Math.cos(a))
}

/**
 * Where the car stands in the photo's world and how it is turned: the point on the ray
 * through the spot, the ground's normal leaned by the bank, and the nose along the heading,
 * laid into that ground. The matrix takes the car's own frame (nose +x, up +y, standing at
 * the origin) into the photo's world.
 */
export function scapeCarMatrix(cam: ScapeCamera, spot: ScapeSpot, aspect: number, noseAxis: CarNose = '+x'): THREE.Matrix4 {
  const q = scapeCameraQuaternion(cam)
  const tv = Math.tan(degToRad(cam.fov) / 2)
  const nx = spot.x * 2 - 1
  const ny = 1 - spot.y * 2
  const ray = new THREE.Vector3(nx * tv * aspect, ny * tv, -1).normalize().applyQuaternion(q)
  const at = ray.multiplyScalar(spot.distance)
  const rise = horizontal(spot.bankToward)
  const b = degToRad(spot.bank)
  const up = new THREE.Vector3(0, Math.cos(b), 0).addScaledVector(rise, -Math.sin(b)).normalize()
  const nose = horizontal(spot.heading)
  nose.addScaledVector(up, -nose.dot(up)).normalize()
  const right = new THREE.Vector3().crossVectors(nose, up).normalize()
  // The model's own nose axis goes to `nose`; the other level axis follows, never mirrored.
  const neg = (v: THREE.Vector3): THREE.Vector3 => v.clone().negate()
  const basis: Record<CarNose, [THREE.Vector3, THREE.Vector3]> = {
    '+x': [nose, right],
    '-x': [neg(nose), neg(right)],
    '+z': [neg(right), nose],
    '-z': [right, neg(nose)]
  }
  const [x, z] = basis[noseAxis]
  return new THREE.Matrix4().makeBasis(x, up, z).setPosition(at)
}

/** The sun's direction (toward the sun) in the photo's world. */
export function scapeSunDirection(sun: ScapeSun): THREE.Vector3 {
  const el = degToRad(sun.elevation)
  return horizontal(sun.azimuth).multiplyScalar(Math.cos(el)).setY(Math.sin(el)).normalize()
}

/**
 * The camera and the sun in the car's frame, where the 3D view keeps the car: standing at the
 * origin on y = 0, nose +x.
 */
export function scapeInCarFrame(cam: ScapeCamera, spot: ScapeSpot, sun: ScapeSun, aspect: number, nose: CarNose = '+x'): { position: THREE.Vector3; quaternion: THREE.Quaternion; sun: THREE.Vector3 } {
  const car = scapeCarMatrix(cam, spot, aspect, nose)
  const inv = car.clone().invert()
  const camWorld = new THREE.Matrix4().makeRotationFromQuaternion(scapeCameraQuaternion(cam))
  const camCar = inv.clone().multiply(camWorld)
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  camCar.decompose(position, quaternion, new THREE.Vector3())
  const sunDir = scapeSunDirection(sun).transformDirection(inv)
  return { position, quaternion, sun: sunDir }
}

/**
 * The ground under the car in a scene photo: clear except for the car's shadow, which fades out
 * toward the plane's edge (a 1 x 1 plane, scaled), so a long evening shadow does not end in a line.
 */
export function scapeShadowMaterial(opacity: number): THREE.ShadowMaterial {
  const m = new THREE.ShadowMaterial({ opacity, depthWrite: false })
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vScapeXY;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScapeXY = position.xy;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vScapeXY;')
      .replace('gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );', 'gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) * ( 1.0 - smoothstep( 0.3, 0.5, length( vScapeXY ) ) ) );')
  }
  return m
}

/**
 * Lays the car over the photo. `black` and `white` are the same render of the car and its
 * shadow over a black and a white background; their difference is how much of the photo shows
 * through each pixel, channel by channel, so glass tints the photo behind it and the shadow
 * darkens it.
 */
export function composeScape(photo: CanvasImageSource, black: ImageData, white: ImageData, width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(photo, 0, 0, width, height)
  const img = g.getImageData(0, 0, width, height)
  composeScapePixels(img.data, black.data, white.data)
  g.putImageData(img, 0, 0)
  return c
}

/** out = car + (white - black) * photo, per channel: the white pass shows how much light gets through. Pure, for tests. */
export function composeScapePixels(photo: Uint8ClampedArray, black: Uint8ClampedArray, white: Uint8ClampedArray): void {
  for (let i = 0; i < photo.length; i += 4) {
    for (let k = 0; k < 3; k++) {
      const b = black[i + k]
      const through = Math.max(0, white[i + k] - b)
      photo[i + k] = b + (through * photo[i + k]) / 255
    }
  }
}

export const SCAPE_SCENES: ScapeScene[] = [
  {
    id: 'daytona-banking',
    label: 'Daytona Banking',
    hint: 'Turn 1 at Daytona International Speedway, 31 degrees of banking, afternoon sun',
    image: 'scapes/daytona-banking.jpg',
    credit: 'Photo: Paulo Guereta, CC BY 2.0, via Wikimedia Commons',
    camera: { fov: 40, pitch: 0, roll: 0 },
    spots: [{ x: 0.5, y: 0.6, distance: 20, heading: 0, bank: 0, bankToward: 90 }],
    sun: { azimuth: 120, elevation: 40 },
    exposure: 0,
    shadow: 0.7,
    softness: 0.0006
  }
]

export function scapeScene(id: string): ScapeScene | undefined {
  return SCAPE_SCENES.find((s) => s.id === id)
}
