import * as THREE from 'three'
import type { MaterialImagesMap } from '../types/game'

export function canvas2d(n: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas')
  c.width = c.height = n
  return c.getContext('2d')!
}

export function tracePoly(c: CanvasRenderingContext2D, p: [number, number][]): void {
  if (!p.length) return
  c.beginPath()
  c.moveTo(...p[0])
  for (let i = 1; i < p.length; i++) c.lineTo(...p[i])
}

export interface MaterialTextures {
  sky: THREE.Texture
  stone: THREE.Texture
  paving: THREE.Texture
  normal: THREE.Texture
  road: THREE.Texture
  grass: THREE.Texture
  bark: THREE.Texture
  leather: THREE.Texture
  cloth: THREE.Texture
}

export function loadPackedTextures(images: MaterialImagesMap): MaterialTextures {
  const loader = new THREE.TextureLoader()
  const load = (src: string, key: string): THREE.Texture => {
    const tex = loader.load(src)
    if (key !== 'normal') tex.colorSpace = THREE.SRGBColorSpace
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping
    tex.anisotropy = key === 'paving' || key === 'road' || key === 'stone' ? 8 : 2
    return tex
  }
  return {
    sky: load(images.sky, 'sky'),
    stone: load(images.stone, 'stone'),
    paving: load(images.paving, 'paving'),
    normal: load(images.normal, 'normal'),
    road: load(images.road, 'road'),
    grass: load(images.grass, 'grass'),
    bark: load(images.bark, 'bark'),
    leather: load(images.leather, 'leather'),
    cloth: load(images.cloth, 'cloth'),
  }
}

export function createEnvironmentLighting(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  skyTex: THREE.Texture,
): THREE.Texture {
  const fallbackEnv = skyTex.clone()
  fallbackEnv.mapping = THREE.EquirectangularReflectionMapping
  fallbackEnv.colorSpace = THREE.SRGBColorSpace
  fallbackEnv.needsUpdate = true

  const gl = renderer.getContext?.()
  const canPMREM = Boolean(
    gl &&
      (renderer.capabilities?.isWebGL2 || renderer.extensions?.has('OES_texture_half_float')),
  )

  if (canPMREM) {
    try {
      const pmrem = new THREE.PMREMGenerator(renderer)
      pmrem.compileEquirectangularShader()
      const envScene = new THREE.Scene()
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(20, 24, 16),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          vertexShader:
            'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
          fragmentShader: `varying vec3 v;void main(){
           vec3 d=normalize(v);
           vec3 skyCol=mix(vec3(1.,.74,.48),vec3(.14,.42,.82),smoothstep(-.05,.55,d.y));
           vec3 gndCol=vec3(.26,.22,.17);
           vec3 c=mix(gndCol,skyCol,smoothstep(-.18,.04,d.y));
           float sunDot=max(dot(d,normalize(vec3(-.427,.388,-.816))),0.);
           c+=vec3(1.,.75,.42)*pow(sunDot,24.)*3.5;
           gl_FragColor=vec4(c,1.);
          }`,
        }),
      )
      envScene.add(dome)
      const fallbackTarget = pmrem.fromScene(envScene, 0.04)
      scene.environment = fallbackTarget.texture
      dome.geometry.dispose()
      ;(dome.material as THREE.Material).dispose()

      const applyImg = () => {
        try {
          const next = pmrem.fromEquirectangular(skyTex)
          scene.environment = next.texture
          fallbackTarget.dispose()
        } catch {
          // Retain procedural dome environment on constrained drivers.
        }
      }
      if (skyTex.image && (skyTex.image as HTMLImageElement).complete !== false) {
        applyImg()
      } else {
        const check = setInterval(() => {
          if (skyTex.image && (skyTex.image as HTMLImageElement).complete !== false) {
            clearInterval(check)
            applyImg()
          }
        }, 60)
      }
    } catch {
      scene.environment = fallbackEnv
    }
  } else {
    scene.environment = fallbackEnv
  }

  return fallbackEnv
}

export function createCanopyTexture(): THREE.CanvasTexture {
  const leaf = canvas2d(256)
  let s = 17
  const next = () => {
    s = (s * 16807) % 2147483647
    return s / 2147483647
  }
  for (let i = 0; i < 150; i++) {
    const a = next() * Math.PI * 2
    const r = Math.sqrt(next()) * 94
    const x = 128 + Math.cos(a) * r * 1.12
    const y = 128 + Math.sin(a) * r * 0.94
    if (Math.hypot(x - 128, y - 128) > 108) continue
    const rot = next() * Math.PI
    const L = 12 + next() * 14
    const W = L * 0.42
    leaf.save()
    leaf.translate(x, y)
    leaf.rotate(rot)
    const shade = (68 + next() * 52) | 0
    leaf.fillStyle = `rgb(${(shade * 0.42) | 0},${shade},${(shade * 0.21) | 0})`
    leaf.beginPath()
    leaf.moveTo(-L * 0.5, 0)
    leaf.quadraticCurveTo(0, -W, L * 0.5, 0)
    leaf.quadraticCurveTo(0, W, -L * 0.5, 0)
    leaf.fill()
    leaf.restore()
  }
  const tex = new THREE.CanvasTexture(leaf.canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 2
  return tex
}

export interface WorldUniforms {
  uSunDir: { value: THREE.Vector3 }
  uZenith: { value: THREE.Color }
  uHorizon: { value: THREE.Color }
  uCloud: { value: number }
  uNight: { value: number }
  uWet: { value: number }
  uRainTime: { value: number }
  uWindTime: { value: number }
  screenSize: { value: THREE.Vector2 }
  reflectionMap: { value: THREE.Texture | null }
}

export function createWorldUniforms(): WorldUniforms {
  return {
    uSunDir: { value: new THREE.Vector3(-0.427, 0.388, -0.816).normalize() },
    uZenith: { value: new THREE.Color(0x1f62b5) },
    uHorizon: { value: new THREE.Color(0xf4b678) },
    uCloud: { value: 0 },
    uNight: { value: 0 },
    uWet: { value: 0 },
    uRainTime: { value: 0 },
    uWindTime: { value: 0 },
    screenSize: { value: new THREE.Vector2(1366, 768) },
    reflectionMap: { value: null },
  }
}

export function createSkyDome(u: WorldUniforms): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(520, 48, 28)
  const stars: number[] = []
  const sv = new THREE.Vector3()
  for (let i = 0; i < 650; i++) {
    sv.set(Math.random() - 0.5, Math.random() * 0.9 + 0.05, Math.random() - 0.5)
      .normalize()
      .multiplyScalar(480)
    stars.push(sv.x, sv.y, sv.z)
  }
  const starGeo = new THREE.BufferGeometry()
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(stars, 3))
  const starMat = new THREE.PointsMaterial({
    color: 0xeef5ff,
    size: 1.5,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
  const starField = new THREE.Points(starGeo, starMat)

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: u.uSunDir,
      uZenith: u.uZenith,
      uHorizon: u.uHorizon,
      uCloud: u.uCloud,
      uNight: u.uNight,
      uTime: u.uWindTime,
    },
    vertexShader:
      'varying vec3 vWorld;void main(){vWorld=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `
      uniform vec3 uSunDir,uZenith,uHorizon;
      uniform float uCloud,uNight,uTime;
      varying vec3 vWorld;
      float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
      void main(){
        vec3 d=normalize(vWorld);
        float h=clamp(d.y,0.,1.);
        vec3 col=mix(uHorizon,uZenith,pow(h,.58));
        float sunDot=max(dot(d,normalize(uSunDir)),0.);
        float mie=pow(sunDot,14.)*(1.-.65*uCloud);
        col+=mix(vec3(1.,.72,.38),vec3(.45,.55,.85),uNight)*mie*(.55-uNight*.35);
        float disc=smoothstep(.9988,.9996,sunDot)*(1.-uNight)*(1.-uCloud*.85);
        col+=vec3(4.2,3.4,2.4)*disc;
        if(d.y>.02){
          vec2 cuv=d.xz/(d.y+.18)*1.7+vec2(uTime*.006,uTime*.002);
          float c=(noise(cuv)*.6+noise(cuv*2.3)*.4);
          float cloudMask=smoothstep(.54-.28*uCloud,.88-.22*uCloud,c)*smoothstep(.02,.25,d.y);
          vec3 cloudCol=mix(vec3(1.,.96,.9),vec3(.12,.15,.22),uNight);
          cloudCol=mix(cloudCol,vec3(.55,.6,.66),uCloud*.65);
          col=mix(col,cloudCol,cloudMask*(.55+.3*uCloud));
        }
        gl_FragColor=vec4(col,1.);
      }
    `,
  })
  const sky = new THREE.Mesh(skyGeo, mat)
  sky.userData.starMat = starMat
  sky.add(starField)
  return sky
}

export function attachRoadPuddleShader(
  material: THREE.MeshStandardMaterial,
  tex: MaterialTextures,
  u: WorldUniforms,
): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.normalTile = { value: tex.normal }
    shader.uniforms.roadTex = { value: tex.road }
    shader.uniforms.grassTex = { value: tex.grass }
    shader.uniforms.stoneTex = { value: tex.stone }
    shader.uniforms.mirror = u.reflectionMap
    shader.uniforms.screen = u.screenSize
    shader.uniforms.wetness = u.uWet
    shader.uniforms.rainTime = u.uRainTime

    shader.vertexShader =
      'varying vec3 worldPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nworldPos=(modelMatrix*vec4(transformed,1.)).xyz;',
      )

    shader.fragmentShader =
      `varying vec3 worldPos;uniform sampler2D normalTile,roadTex,grassTex,stoneTex,mirror;uniform vec2 screen;uniform float wetness,rainTime;
      float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y);}
      \n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          #include <map_fragment>
          vec3 baseCol=diffuseColor.rgb;
          float lum=dot(baseCol,vec3(.299,.587,.114));
          float isAsphalt=step(abs(baseCol.r-baseCol.b),.035)*smoothstep(.04,.09,lum)*(1.-smoothstep(.14,.22,lum));
          float isPaving=smoothstep(.20,.30,lum)*step(.03,baseCol.r-baseCol.b);
          float isGrass=smoothstep(.018,.06,baseCol.g-baseCol.b)*smoothstep(.01,.045,baseCol.g-baseCol.r*.88);
          float isHard=clamp(isAsphalt+isPaving,0.,1.);

          vec2 uvA=worldPos.xz*.28;
          vec2 uvB=worldPos.xz*.073;
          float aspTex=mix(texture2D(roadTex,uvA).r,texture2D(roadTex,uvB).r,.42);
          float crack=1.-smoothstep(0.,.035,abs(n2(worldPos.xz*.19)-.5))*isAsphalt;
          float patchMask=smoothstep(.76,.88,n2(worldPos.xz*.025))*isAsphalt;
          float stoneGrain=texture2D(stoneTex,worldPos.xz*.42).r;
          float turfGrain=mix(texture2D(grassTex,worldPos.xz*.22).r,texture2D(grassTex,worldPos.xz*.04).r,.45);
          float tireTrack=exp(-pow((abs(worldPos.z-worldPos.x*.055)-2.7)*.55,2.))*.14*smoothstep(-480.,40.,worldPos.x);

          diffuseColor.rgb*=mix(1.,.74+.52*aspTex,isAsphalt);
          diffuseColor.rgb*=1.-crack*.24;
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.78,patchMask*.45);
          diffuseColor.rgb*=mix(1.,.82+.34*stoneGrain,isPaving);
          diffuseColor.rgb*=mix(1.,.78+.46*turfGrain,isGrass);
          diffuseColor.rgb*=1.-tireTrack*isHard;

          float pNoise=n2(worldPos.xz*.095)+n2(worldPos.xz*.31)*.45-.2;
          float puddleMask=smoothstep(.58-.34*wetness,.86-.24*wetness,pNoise)*isHard*smoothstep(.05,.28,wetness);
          float dampRim=smoothstep(.45-.28*wetness,.62-.28*wetness,pNoise)*isHard*wetness;
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.54,dampRim*.6);
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*.42,puddleMask*.75);
          `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          float nDistFade=1.-smoothstep(28.,95.,length(worldPos-cameraPosition));
          vec3 jointN=texture2D(normalTile,worldPos.xz*.45).xyz*2.-1.;
          vec2 ripUv=worldPos.xz*2.1;
          float ripple=sin(length(fract(ripUv)-.5)*28.-rainTime*9.)*exp(-length(fract(ripUv)-.5)*4.)*puddleMask;
          vec3 perturb=vec3(jointN.xy*(.55*isPaving+.25*isAsphalt)*nDistFade*(1.-puddleMask*.85)+vec2(ripple*.14),0.);
          normal=normalize(normal+(viewMatrix*vec4(perturb.x,0.,perturb.y,0.)).xyz);
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          float dryRough=mix(.91,.82+.12*aspTex,isAsphalt);
          dryRough=mix(dryRough,.94,isGrass);
          roughnessFactor=mix(dryRough,.07,clamp(puddleMask+wetness*.25*isHard,0.,1.));
          `,
        )
        .replace(
          '#include <dithering_fragment>',
          `
          vec2 screenUv=gl_FragCoord.xy/screen;
          vec3 skyRefl=texture2D(mirror,vec2(screenUv.x,1.-screenUv.y)).rgb;
          float ndotv=clamp(dot(normalize(vNormal),normalize(vViewPosition)),.05,1.);
          float fres=mix(.06,.88,pow(1.-ndotv,4.));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,skyRefl,fres*puddleMask*.78);
          #include <dithering_fragment>
          `,
        )
  }
}
