'use strict'
const $=id=>document.getElementById(id), T=THREE, pi=Math.PI, {sin,cos,hypot,abs}=Math
const scene=new T.Scene(), camera=new T.PerspectiveCamera(64,1,.08,650)
const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'})
document.body.append(renderer.domElement)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=1.06
const PRESETS={
 low:{scale:.72,shadow:512,refl:false,bloom:false,drawDist:380,trafficMax:10},
 medium:{scale:.9,shadow:1024,refl:false,bloom:false,drawDist:540,trafficMax:16},
 high:{scale:1,shadow:2048,refl:true,bloom:true,drawDist:760,trafficMax:26},
 ultra:{scale:1.15,shadow:2048,refl:true,bloom:true,drawDist:1024,trafficMax:34},
 cinematic:{scale:1.35,shadow:2048,refl:true,bloom:true,drawDist:1250,trafficMax:34}
}
const autoPreset=(typeof navigator!=='undefined'&&navigator.deviceMemory&&navigator.deviceMemory<=4)||innerWidth<760||(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches)?'medium':'high'
let quality=autoPreset,drawDist=PRESETS[quality].drawDist,trafficMax=PRESETS[quality].trafficMax
let targetsReady=false
function resize(){
 const s=PRESETS[quality].scale
 renderer.setPixelRatio(Math.min(devicePixelRatio*s,1.65,Math.max(.65,s*Math.sqrt(2304000/(innerWidth*innerHeight)))))
 renderer.setSize(innerWidth,innerHeight)
 camera.aspect=innerWidth/innerHeight
 camera.fov=camera.aspect<1?79:64
 camera.updateProjectionMatrix()
 if(targetsReady)resizeTargets()
}
resize();onresize=resize
scene.fog=new T.FogExp2(0xead0b3,.0042)
const hemi=new T.HemisphereLight(0xb4d2ff,0x997c60,1.25)
scene.add(hemi)
const sun=new T.DirectionalLight(0xffd6a1,3.15)
sun.position.set(-58,52,-110);scene.add(sun,sun.target)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
renderer.shadowMap.autoUpdate=false
sun.castShadow=true
sun.shadow.mapSize.set(PRESETS[quality].shadow,PRESETS[quality].shadow)
Object.assign(sun.shadow.camera,{left:-64,right:64,top:64,bottom:-64,near:1,far:240})
sun.shadow.camera.updateProjectionMatrix()
sun.shadow.normalBias=.026
sun.shadow.bias=-.00022
let shadowX=Infinity,shadowZ=Infinity
/* All image data is bundled, so file:// play does not need a server. */
const maps={}
for(const [key,src] of Object.entries(materialImages)){
 const texture=new T.TextureLoader().load(src)
 if(key!=='normal')texture.colorSpace=T.SRGBColorSpace
 texture.wrapS=texture.wrapT=T.RepeatWrapping
 texture.anisotropy=key==='paving'||key==='road'||key==='stone'?8:2
 maps[key]=texture
}
let envTarget=null
const canPMREM=!!(renderer.getContext&&typeof T.PMREMGenerator==='function'&&(renderer.capabilities?.isWebGL2||renderer.extensions?.has('OES_texture_half_float')))
function buildFallbackEnv(pmrem){
 const envScene=new T.Scene()
 const dome=new T.Mesh(new T.SphereGeometry(20,24,16),new T.ShaderMaterial({
  side:T.BackSide,
  vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec3 v;void main(){
   vec3 d=normalize(v);
   vec3 skyCol=mix(vec3(1.,.74,.48),vec3(.14,.42,.82),smoothstep(-.05,.55,d.y));
   vec3 gndCol=vec3(.26,.22,.17);
   vec3 c=mix(gndCol,skyCol,smoothstep(-.18,.04,d.y));
   float sunDot=max(dot(d,normalize(vec3(-.427,.388,-.816))),0.);
   c+=vec3(1.,.75,.42)*pow(sunDot,24.)*3.5;
   gl_FragColor=vec4(c,1.);
  }`
 }))
 envScene.add(dome)
 const rt=pmrem.fromScene(envScene,.04)
 dome.geometry.dispose();dome.material.dispose()
 return rt
}
function setupEnvironment(tex){
 if(!canPMREM)return
 try{
  const pmrem=new T.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()
  const applyEnv=()=>{
   const next=pmrem.fromEquirectangular(tex)
   if(envTarget)envTarget.dispose()
   envTarget=next
   scene.environment=next.texture
  }
  envTarget=buildFallbackEnv(pmrem)
  scene.environment=envTarget.texture
  if(tex.image&&(tex.image.width||tex.isDataTexture))applyEnv()
  else if(tex.addEventListener)tex.addEventListener('load',applyEnv,{once:true})
 }catch(_){}
}
const reflection=new T.TextureLoader().load(materialImages.sky,()=>{
 if(canPMREM&&!envTarget)setupEnvironment(reflection)
})
reflection.colorSpace=T.SRGBColorSpace
reflection.mapping=T.EquirectangularReflectionMapping
setupEnvironment(reflection)
const fallbackEnv=canPMREM?null:reflection
maps.sky.addEventListener('dispose',()=>{reflection.dispose();if(envTarget)envTarget.dispose()})
const bounce=new T.DirectionalLight(0xb2ccf2,.95)
bounce.position.set(55,32,95);scene.add(bounce)
const uSunDir={value:new T.Vector3(-.427,.388,-.816)}
const uZenith={value:new T.Color(0x1f62b5)},uHorizon={value:new T.Color(0xf4b678)}
const uCloud={value:0},uNight={value:0},uRainTime={value:0}
const sky=new T.Mesh(new T.SphereGeometry(500,48,32),new T.ShaderMaterial({
 uniforms:{panorama:{value:maps.sky},uSunDir,uZenith,uHorizon,uCloud,uNight,uRainTime},side:T.BackSide,depthWrite:false,
 vertexShader:'varying vec3 v;void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
 fragmentShader:`varying vec3 v;uniform sampler2D panorama;uniform vec3 uSunDir;uniform vec3 uZenith,uHorizon;uniform float uCloud,uNight,uRainTime;
 float hash2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 void main(){
  vec3 d=normalize(v);
  vec2 uv=vec2(atan(d.z,d.x)*0.159155+0.924,0.505+asin(max(0.,d.y))*0.31);
  vec3 tex=texture2D(panorama,uv).rgb;
  tex=pow(tex,vec3(2.3,2.15,2.12));
  vec3 grad=mix(uHorizon,uZenith,smoothstep(-.02,.52,d.y));
  vec3 c=mix(grad,tex*uHorizon*1.35,.55*(1.-uNight)*(1.-.6*uCloud));
  c=mix(c,mix(uHorizon,uZenith,smoothstep(-.02,.45,d.y))*vec3(.65,.70,.78),uCloud*.65);
  float s=max(dot(d,normalize(uSunDir)),0.);
  float sunVis=(1.-uNight)*(1.-.78*uCloud);
  c+=(vec3(.52,.25,.05)*pow(s,6.)+vec3(1.15,.76,.35)*pow(s,48.)+vec3(2.4,1.9,1.25)*smoothstep(.9991,.99975,s))*sunVis;
  if(uNight>.05&&d.y>.05){
   vec2 starUv=d.xz/(d.y+.25)*140.;
   vec2 starCell=floor(starUv);
   vec2 starF=fract(starUv)-.5;
   float rnd=hash2(starCell);
   float st=step(.985,rnd)*smoothstep(.22,.02,length(starF))*smoothstep(.08,.35,d.y);
   c+=vec3(.78,.85,1.)*st*uNight*(1.-uCloud)*1.4;
  }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
 }`}))
scene.add(sky)
// Reflect the view about the flat road. The second vertical flip restores a
// right-handed camera, so screen UVs only need a single Y reversal.
const roadMirror=new T.WebGLRenderTarget(960,540,{depthBuffer:true})
targetsReady=true
const underRoad=new T.PerspectiveCamera()
const flipY=new T.Matrix4().makeScale(1,-1,1),mirrorPose=new T.Matrix4()
const wet={value:0},screenSize={value:new T.Vector2()}
let wetness=0,todMode='golden',weatherMode='clear',handlingMode='arcade'
function resizeTargets(){
 const w=Math.min(1024,Math.max(480,Math.round(innerWidth*.75)))
 const h=Math.min(576,Math.max(270,Math.round(innerHeight*.75)))
 if(roadMirror.setSize&&(roadMirror.width!==w||roadMirror.height!==h))roadMirror.setSize(w,h)
}
resizeTargets()
let reflections=PRESETS[quality].refl&&innerWidth>=700
$('reflections').checked=reflections
$('reflections').onchange=()=>{reflections=$('reflections').checked}
function drawReflection(){
 wet.value=0
 if(!reflections||wetness<.03||camera.position.y>42||!renderer.setRenderTarget)return
 camera.updateMatrixWorld()
 mirrorPose.multiplyMatrices(flipY,camera.matrixWorld).multiply(flipY)
 mirrorPose.decompose(underRoad.position,underRoad.quaternion,underRoad.scale)
 underRoad.projectionMatrix.copy(camera.projectionMatrix)
 underRoad.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
 underRoad.far=camera.far
 underRoad.near=camera.near
 renderer.getDrawingBufferSize(screenSize.value)
 const previous=renderer.getRenderTarget()
 terrain.visible=backdrop.visible=false
 try{
  renderer.setRenderTarget(roadMirror)
  renderer.render(scene,underRoad)
 }finally{
  renderer.setRenderTarget(previous)
  terrain.visible=backdrop.visible=true
 }
 wet.value=wetness*(1-ease((camera.position.y-15)/27))
}

function finishGround(plane){
 plane.material.onBeforeCompile=shader=>{
  shader.uniforms.puddleMap={value:roadMirror.texture}
  shader.uniforms.screenSize=screenSize
  shader.uniforms.wet=wet
  shader.uniforms.uRainTime=uRainTime
  for(let key of ['paving','normal','grass','road'])shader.uniforms['tex_'+key]={value:maps[key]}
  shader.fragmentShader='uniform vec2 screenSize;uniform float wet,uRainTime;uniform sampler2D puddleMap;uniform sampler2D tex_paving,tex_normal,tex_grass,tex_road;\n'+shader.fragmentShader
   .replace('#include <map_fragment>',`
    #include <map_fragment>
    vec3 base=diffuseColor.rgb;
    vec2 metres=(vMapUv-.5)*2048.;
    vec2 paths=mat2(.9985,.0549,-.0549,.9985)*metres;
    vec2 tile=paths/3.45;
    float paving=smoothstep(.065,.15,base.r-base.g);
    float turf=smoothstep(.055,.14,base.g-base.b)*(1.-paving);
    float asphalt=(1.-smoothstep(.12,.25,base.r))*(1.-turf);
    vec3 stones=texture2D(tex_paving,tile).rgb*vec3(1.36,1.20,1.10);
    float stoneVar=.93+.14*texture2D(tex_road,paths/14.).r;
    float blades=texture2D(tex_grass,metres/5.5).r;
    float macroGrass=texture2D(tex_grass,metres/34.).g;
    float tar=texture2D(tex_road,metres/3.8).r;
    float microTar=texture2D(tex_road,metres/1.1).g;
    float crack=1.-smoothstep(.012,.042,abs(sin(metres.x*.31+sin(metres.y*.47)*2.2))*abs(cos(metres.y*.27-metres.x*.18)));
    float patched=.88+.22*smoothstep(.45,.65,texture2D(tex_grass,metres/19.).b);
    vec3 finish=mix(base,(vec3(.036,.039,.046)+tar*1.25+microTar*.35)*patched*(1.-.38*crack),asphalt);
    finish=mix(finish,vec3(.105,.156,.042)*(.46+blades*2.4)*(.82+.36*macroGrass),turf);
    float tyreWear=1.-.15*exp(-pow(abs(abs(paths.y)-2.4)*1.1,2.));
    float curbDust=1.+.16*smoothstep(5.5,8.5,abs(paths.y))*paving;
    finish=mix(finish,stones*stoneVar*tyreWear*vec3(curbDust,curbDust*.97,curbDust*.92),paving);
    float nearby=1.-smoothstep(95.,475.,length(vViewPosition));
    float patches=texture2D(tex_grass,paths*vec2(.062,.105)).r+.48*texture2D(tex_grass,paths*vec2(.21,.31)).r;
    float basin=sin(paths.x*1.12+sin(paths.y*1.8))+cos(paths.y*.94+paths.x*.35);
    float puddle=smoothstep(.56,.74,patches+tar*.42+.11*basin);
    float dampness=nearby*clamp(paving+asphalt,0.,1.)*wet;
    float waterMask=smoothstep(.3,.75,puddle)*dampness;
    finish*=mix(1.,.74-.34*puddle,dampness);
    diffuseColor.rgb=mix(base,finish,nearby);
   `).replace('#include <roughnessmap_fragment>',`
    #include <roughnessmap_fragment>
    float surfRough=mix(.76,.85,asphalt);
    surfRough=mix(surfRough,.94,turf);
    surfRough=mix(surfRough,.72,paving);
    roughnessFactor=mix(surfRough,mix(.34,.04,puddle),dampness);
   `).replace('#include <normal_fragment_maps>',`
    #include <normal_fragment_maps>
    vec2 grit=texture2D(tex_normal,tile).rg*2.-1.;
    float dropRipple=sin(length(fract(paths*.42)-.5)*36.-uRainTime*9.5)*exp(-length(fract(paths*.42)-.5)*4.)*.022;
    float ripple=(sin(paths.x*9.5+paths.y*6.2+uRainTime*3.)+cos(paths.y*11.3-paths.x*5.1-uRainTime*2.4))*.01+dropRipple;
    vec2 nOff=mix(grit*(.18+.62*paving),vec2(ripple),waterMask*.88)*nearby;
    normal=normalize(normal+mat3(viewMatrix)*vec3(nOff.x,0.,-nOff.y));
   `).replace('#include <opaque_fragment>',`
    if(wet>.01){
     vec2 refl=gl_FragCoord.xy/screenSize;
     refl.y=1.-refl.y;
     float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
     vec2 rough=vec2(grit.x,grit.y)*(.065-.048*puddle)*(1.-.6*waterMask);
     vec3 gleam=texture2D(puddleMap,clamp(refl+rough,vec2(.002),vec2(.998))).rgb;
     float fresnel=.025+.975*pow(grazing,5.);
     float coat=mix(.015,.36,puddle)+fresnel*(.10+.38*puddle);
     outgoingLight=mix(outgoingLight,gleam,clamp(coat*dampness,0.,.62));
    }
    #include <opaque_fragment>
   `)
 }
}
// Alpha-tested branches let daylight through the crown and cast patterned shadows.
let seed=74
const windTime={value:0}
function canopyTexture(){
 const c=canvas2d(512)
 for(let i=0;i<165;i++){
  const t=rand()*pi*2,r=Math.sqrt(rand())*(162+34*sin(5*t)+20*sin(9*t+1.43))
  const a=256+r*cos(t),b=256+r*sin(t)
  const depth=r/195
  const light=Math.floor(26+depth*34+rand()*36+(512-b)*.11)
  c.strokeStyle='#332a1b';c.lineWidth=2.2;c.beginPath();c.moveTo(246,328);c.lineTo(a,b);c.stroke()
  for(let j=0;j<88;j++){
   const u=rand()*pi*2,l=rand()*46,lx=a+cos(u)*l,ly=b+sin(u)*l
   const value=light+Math.floor(rand()*44)
   const len=6+rand()*6,wid=2.2+rand()*1.8,ca=cos(u),sa=sin(u)
   c.fillStyle='rgb('+Math.floor(value*.72)+','+Math.min(255,Math.floor(value*1.04))+','+Math.floor(value*.42)+')'
   c.beginPath()
   c.moveTo(lx-ca*len*.4,ly-sa*len*.4)
   c.quadraticCurveTo(lx-sa*wid,ly+ca*wid,lx+ca*len,ly+sa*len)
   c.quadraticCurveTo(lx+sa*wid,ly-ca*wid,lx-ca*len*.4,ly-sa*len*.4)
   c.fill()
  }
 }
 const map=new T.CanvasTexture(c.canvas);map.colorSpace=T.SRGBColorSpace
 return map
}
const leafCard=new T.PlaneGeometry(1,1),branch=new T.CylinderGeometry(.26,.52,1,8)
const leaves=new T.MeshStandardMaterial({map:canopyTexture(),alphaTest:.36,side:T.DoubleSide,roughness:.74,metalness:0,envMapIntensity:.65})
leaves.onBeforeCompile=shader=>{
 shader.uniforms.uWindTime=windTime
 shader.vertexShader='uniform float uWindTime;\nvarying vec3 leafWorld;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
  #include <begin_vertex>
  vec4 lw=vec4(position,1.);
  #ifdef USE_INSTANCING
   lw=instanceMatrix*lw;
  #endif
  float sway=sin(uWindTime*2.1+lw.x*.37+lw.z*.29)*smoothstep(.1,.9,uv.y)*.11;
  transformed.x+=sway;transformed.z+=sway*.65;
  leafWorld=(modelMatrix*lw).xyz;
 `)
 shader.fragmentShader='varying vec3 leafWorld;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
  vec3 viewDirW=normalize(cameraPosition-leafWorld);
  float backSun=pow(max(dot(-viewDirW,normalize(vec3(-.427,.388,-.816))),0.),4.);
  outgoingLight+=diffuseColor.rgb*vec3(1.15,.95,.45)*backSun*.38;
  #include <opaque_fragment>
 `)
}
const bark=new T.MeshStandardMaterial({map:maps.bark,bumpMap:maps.bark,bumpScale:.06,roughness:.94,metalness:0,envMapIntensity:.4})
maps.bark.repeat.set(1,3)
function tree(x,z,species=-1){
 if(species<0)species=Math.floor(rand()*3)
 const tall=species===1?1.25:species===2?1.08:1
 const h=(7.6+rand()*5.4)*tall
 part(branch,0xffffff,x,h*.245,z,species===1?.44:.56,h*.49,species===1?.44:.56)
 const near=Math.abs(x)<210&&Math.abs(z)<85
 const tintG=species===1?.64+.20*rand():species===2?.72+.22*rand():.66+.22*rand()
 const shade=new T.Color().setRGB(.58+.28*rand(),tintG,.52+.26*rand())
 const n=near?9:3
 for(let i=0;i<n;i++){
  let a=i*2.4+h,r=(i%3===0?.07:species===1?.13:species===2?.28:.22)*h
  let X=x+sin(a)*r*1.32,Z=z+cos(a)*r*1.32,Y=h*(i%3===0?.84:species===1?.66:.54)+rand()*1.35
  if(near){
   const start=new T.Vector3(x,h*.28,z),end=new T.Vector3(X,Y,Z)
   const dir=end.clone().sub(start)
   let e=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.clone().normalize()))
   part(branch,0xf4e9cf,(x+X)/2,(Y+h*.28)/2,(z+Z)/2,.23,dir.length(),.23,e.x,e.y,e.z)
  }
  let width=h*(near?(species===1?.46:.68):(species===1?.62:.92))
  part(leafCard,shade,X,Y,Z,width,width*(species===1?.9:.68),1,rand()*.91-.45,a,rand()-.5)
  if(near)part(leafCard,shade,X,Y+.22,Z,width,width*.66,1,.72,a+1.35,.3)
 }
}


function rand(){seed=seed*16807%2147483647;return seed/2147483647}
const cube=new T.BoxGeometry(),ball=new T.DodecahedronGeometry(.5,0),tube=new T.CylinderGeometry(.5,.5,1,16),cone=new T.CylinderGeometry(.28,.5,1,12)
const matte=new T.MeshStandardMaterial({roughness:.76,metalness:.06}),tmp=new T.Object3D()
matte.onBeforeCompile=shader=>{
 shader.vertexShader='varying vec3 mPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
  #include <begin_vertex>
  #ifdef USE_INSTANCING
   mPos=(instanceMatrix*vec4(position,1.)).xyz;
  #else
   mPos=position;
  #endif
 `)
 shader.fragmentShader='varying vec3 mPos;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
  #include <color_fragment>
  float grain=fract(sin(dot(floor(mPos*14.),vec3(12.9898,78.233,37.719)))*43758.5453);
  diffuseColor.rgb*=.93+.14*grain;
 `).replace('#include <roughnessmap_fragment>',`
  #include <roughnessmap_fragment>
  float lum=dot(diffuseColor.rgb,vec3(.299,.587,.114));
  float isGold=step(.28,diffuseColor.r-diffuseColor.b)*step(.45,diffuseColor.r);
  float isDarkIron=1.-smoothstep(.04,.16,lum);
  roughnessFactor=mix(.78,.42,isDarkIron);
  roughnessFactor=mix(roughnessFactor,.22,isGold);
 `).replace('#include <metalnessmap_fragment>',`
  #include <metalnessmap_fragment>
  metalnessFactor=mix(metalnessFactor,.35,isDarkIron);
  metalnessFactor=mix(metalnessFactor,.82,isGold);
 `)
}
let batch=new Map(),world=new T.Group()
scene.add(world)
function part(g,c,x,y,z,w,h,d,rx=0,ry=0,rz=0){
 tmp.position.set(x,y,z);tmp.rotation.set(rx,ry,rz);tmp.scale.set(w,h,d);tmp.updateMatrix()
 if(!batch.has(g))batch.set(g,[])
 batch.get(g).push([tmp.matrix.clone(),new T.Color(c)])
}
function finish(parent=world){
 for(const [g,items] of batch){
  const mesh=new T.InstancedMesh(g,g===leafCard?leaves:g===branch?bark:matte,items.length)
  items.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)})
  mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh)
 }
 batch.clear()
}
const box=(...a)=>part(cube,...a),orb=(...a)=>part(ball,...a),cyl=(...a)=>part(tube,...a)
const dark=0x19212a,white=0xfff5df,gold=0xffb418,red=0xce3821,glass=0x354c58
function sign(label,x,y,z,w,h,bg='#b37b4d',angle=0,carved=true){
 let canvas=document.createElement('canvas');canvas.width=512;canvas.height=128
 let ctx=canvas.getContext('2d');ctx.fillStyle=bg;ctx.fillRect(0,0,512,128)
 ctx.strokeStyle=carved?'#d6a374':'white';ctx.lineWidth=carved?4:5;ctx.strokeRect(6,6,500,116)
 ctx.font='bold 62px Arial';ctx.textAlign='center'
 if(carved){ctx.fillStyle='#5c381c';ctx.fillText(label,258,88,474);ctx.fillStyle='#f3d6b0'}
 else ctx.fillStyle='white'
 ctx.fillText(label,256,86,474)
 let map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace
 let panel=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.84,metalness:.02}))
 panel.position.set(x,y,z);panel.rotation.y=angle;panel.receiveShadow=true;gate.add(panel)
}

// A shared tricolour cloth grid keeps the pole edge pinned while the fly moves.
const flagCanvas=canvas2d(512)
for(let i=0;i<3;i++){
 flagCanvas.fillStyle=['#ff8b27','#fffdf7','#118942'][i]
 flagCanvas.fillRect(0,i*512/3,512,172)
}
flagCanvas.strokeStyle='#0b2580';flagCanvas.lineWidth=6
flagCanvas.beginPath();flagCanvas.ellipse(256,256,48,72,0,0,pi*2);flagCanvas.stroke()
flagCanvas.lineWidth=2
for(let i=0;i<24;i++){
 flagCanvas.beginPath();flagCanvas.moveTo(256,256)
 flagCanvas.lineTo(256+48*cos(i*pi/12),256+72*sin(i*pi/12));flagCanvas.stroke()
}
const flagTex=new T.CanvasTexture(flagCanvas.canvas);flagTex.colorSpace=T.SRGBColorSpace
const silk=new T.MeshStandardMaterial({map:flagTex,side:T.DoubleSide,roughness:.70,metalness:0,emissive:0x1b1206,emissiveIntensity:.45})
const flags=[]
function flag(x,y,z,k,base=0){
 cyl(0x494844,x,(y+base)/2,z,.061,y-base,.061)
 orb(0xd5b468,x,y+.03,z,.112,.137,.112)
 const cloth=new T.Mesh(new T.PlaneGeometry(1,1,18,5),silk)
 cloth.position.set(x,y,z)
 cloth.scale.setScalar(k)
 cloth.castShadow=true
 world.add(cloth);flags.push(cloth)
}
let airTime=0
function breeze(dt){
 airTime+=dt;windTime.value=airTime
 for(let i=0;i<flags.length;i++){
  const cloth=flags[i],g=cloth.geometry,p=g.attributes.position,u=g.attributes.uv
  const t=airTime*3.4+i*2.31
  for(let j=0;j<p.count;j++){
   const f=u.getX(j),v=u.getY(j)-1
   const a=7.6*f-t+v*.64
   p.setXYZ(j,2.62*f+.07*f*sin(a),1.8*v-.16*f*f+.066*f*sin(a+.8),f*(.43+.35*sin(a)+.08*sin(2*a)))
  }
  p.needsUpdate=true;g.computeVertexNormals()
 }
}

const stops=[['India Gate',0,0],['Bose Canopy',161,9],['Tilak Marg',307,-290],['Akbar Road',-185,139],['Kartavya Path',-463,-26]]
const LANDMARKS=[
 {name:'India Gate',hi:'इंडिया गेट',x:0,z:0,desc:'42-metre sandstone triumphal arch (1931) designed by Edwin Lutyens, honouring Indian soldiers of WWI.'},
 {name:'Bose Canopy',hi:'नेताजी सुभाष छतरी',x:161,z:9,desc:'6-column red sandstone chhatri east of India Gate housing the black granite statue of Netaji Subhas Chandra Bose.'},
 {name:'Baroda House · Tilak Marg',hi:'बड़ौदा हाउस · तिलक मार्ग',x:307,z:-290,desc:'Heritage Lutyens palace complex (92, -465) along Tilak Marg & C-Hexagon, built for the Maharaja of Baroda.'},
 {name:'Vanijya Bhawan · Akbar Road',hi:'वाणिज्य भवन · अकबर रोड',x:-185,z:139,desc:'Tree-lined Lutyens avenue connecting C-Hexagon toward Vanijya Bhawan and Vigyan Bhavan.'},
 {name:'Central Secretariat · Kartavya Path',hi:'केंद्रीय सचिवालय · कर्तव्य पथ',x:-463,z:-26,desc:'Ceremonial boulevard flanked by DMRC Metro access, sandstone ministries, and manicured lawns.'},
 {name:'National War Memorial',hi:'राष्ट्रीय समर स्मारक',x:346,z:19,desc:'Concentric Amar Chakra & Veerta Chakra granite-and-sandstone memorial with the eternal Amar Jawan Jyoti flame.'},
 {name:'Jaipur House · NGMA',hi:'जयपुर हाउस · राष्ट्रीय आधुनिक कला संग्रहालय',x:413,z:471,desc:'Butterfly-plan Lutyens residence with central dome, now the National Gallery of Modern Art.'},
 {name:'Vigyan Bhavan',hi:'विज्ञान भवन',x:-897,z:195,desc:'Landmark tiered convention centre along Maulana Azad Road blending Lutyens sandstone with Buddhist arch motifs.'},
 {name:'Sher Shah Suri Gate',hi:'शेर शाह सूरी द्वार',x:915,z:497,desc:'16th-century Mughal red-sandstone & quartzite gateway (Lal Darwaza) near Purana Quila Road.'}
]
const ring=ringIds.flatMap(id=>district.find(r=>r[4]===id)[1].slice(0,-1))
ring.push(ring[0])
const roads=district.filter(r=>r[0]==='road').sort((a,b)=>a[2]-b[2])
const grid=new Map(),route=[]
let circuit=0
function segments(p,fn){
 for(let i=1;i<p.length;i++){
  let [a,b]=p[i-1],[c,d]=p[i],l=hypot(c-a,d-b)
  if(l>.01)fn(a,b,(c-a)/l,(d-b)/l,l)
 }
}
segments(ring,(a,b,u,v,l)=>{route.push({a,b,u,v,l,start:circuit});circuit+=l})
function along(s,offset=0){
 s=(s+circuit)%circuit
 let r=route.find(r=>s<r.start+r.l)||route[0],f=s-r.start
 return [r.a+r.u*f-r.v*offset,r.b+r.v*f+r.u*offset,Math.atan2(-r.u,-r.v)]
}
// Build spatial road hash and connected road-graph nodes for Dijkstra route navigation.
const navNodes=[],navAdj=[]
function addNavNode(px,pz){
 for(let i=0;i<navNodes.length;i++){
  if(hypot(navNodes[i][0]-px,navNodes[i][1]-pz)<18)return i
 }
 navNodes.push([px,pz]);navAdj.push([])
 return navNodes.length-1
}
for(let [,p,w,name] of roads){
 let prev=-1
 segments(p,(a,b,u,v,l)=>{
  let r={a,b,u,v,l,w,name}
  for(let i=0;i<=Math.ceil(l/20);i++){
   let k=Math.min(l,i*20),X=Math.floor((a+u*k)/32),Z=Math.floor((b+v*k)/32)
   for(let m=X-1;m<=X+1;m++)for(let n=Z-1;n<=Z+1;n++){
    let key=m*10000+n
    if(!grid.has(key))grid.set(key,new Set())
    grid.get(key).add(r)
   }
  }
  if(w>=4&&abs(a)<1020&&abs(b)<1020){
   const u0=prev>=0?prev:addNavNode(a,b)
   const u1=addNavNode(a+u*l,b+v*l)
   if(u0!==u1){navAdj[u0].push([u1,l]);navAdj[u1].push([u0,l])}
   prev=u1
  }
 })
}
function nearestNav(px,pz){
 let best=0,bd=Infinity
 for(let i=0;i<navNodes.length;i++){
  const d=hypot(navNodes[i][0]-px,navNodes[i][1]-pz)
  if(d<bd){bd=d;best=i}
 }
 return best
}
// Inline Blob Web Worker for off-main-thread Dijkstra route calculation (safe fallback in Node/restricted contexts).
let navWorker=null,navWorkerReq=0
function ensureNavWorker(){
 if(navWorker||typeof Worker==='undefined'||typeof Blob==='undefined'||typeof URL==='undefined')return
 try{
  const src=`let N=[],A=[];self.onmessage=e=>{const d=e.data;if(d.init){N=d.N;A=d.A;return;}const near=(x,z)=>{let b=0,bd=1e12;for(let i=0;i<N.length;i++){const k=Math.hypot(N[i][0]-x,N[i][1]-z);if(k<bd){bd=k;b=i;}}return b;};const s=near(d.x1,d.z1),t=near(d.x2,d.z2),dist=new Float64Array(N.length).fill(1e12),prev=new Int32Array(N.length).fill(-1),vis=new Uint8Array(N.length);dist[s]=0;for(let it=0;it<N.length;it++){let u=-1,best=1e12;for(let i=0;i<N.length;i++)if(!vis[i]&&dist[i]<best){best=dist[i];u=i;}if(u<0||u===t)break;vis[u]=1;for(const [v,w] of A[u])if(dist[u]+w<dist[v]){dist[v]=dist[u]+w;prev[v]=u;}}const out=[[d.x2,d.z2]];for(let c=t;c>=0;c=prev[c]){out.push(N[c]);if(c===s)break;}out.push([d.x1,d.z1]);self.postMessage({id:d.id,pts:out.reverse()});};`
  navWorker=new Worker(URL.createObjectURL(new Blob([src],{type:'application/javascript'})))
  navWorker.postMessage({init:true,N:navNodes,A:navAdj})
 }catch{navWorker=null}
}
function requestRouteAsync(x1,z1,x2,z2,onDone){
 ensureNavWorker()
 if(!navWorker){onDone(computeRoute(x1,z1,x2,z2));return}
 const id=++navWorkerReq
 navWorker.onmessage=e=>{if(e.data?.id===id)onDone(e.data.pts)}
 navWorker.postMessage({id,x1,z1,x2,z2})
}
// IndexedDB persistent storage for discovered landmarks, postcards, and quality preset.
let idbConn=null
function withIDB(fn){
 if(typeof indexedDB==='undefined')return
 if(idbConn){fn(idbConn);return}
 try{
  const req=indexedDB.open('delhi-ride-v1',1)
  req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('state'))req.result.createObjectStore('state')}
  req.onsuccess=()=>{idbConn=req.result;fn(idbConn)}
 }catch{}
}
function persistProgress(){
 withIDB(db=>{try{const tx=db.transaction('state','readwrite');tx.objectStore('state').put({visited:[...visited],postcards:[...postcards],quality},'save')}catch{}})
}
function computeRoute(x1,z1,x2,z2){
 if(!navNodes.length)return [[x1,z1],[x2,z2]]
 const s=nearestNav(x1,z1),t=nearestNav(x2,z2)
 const dist=new Float64Array(navNodes.length).fill(Infinity),prev=new Int32Array(navNodes.length).fill(-1),vis=new Uint8Array(navNodes.length)
 dist[s]=0
 for(let iter=0;iter<navNodes.length;iter++){
  let u=-1,best=Infinity
  for(let i=0;i<navNodes.length;i++)if(!vis[i]&&dist[i]<best){best=dist[i];u=i}
  if(u<0||u===t)break
  vis[u]=1
  for(const [v,w] of navAdj[u]){if(dist[u]+w<dist[v]){dist[v]=dist[u]+w;prev[v]=u}}
 }
 const out=[[x2,z2]]
 for(let cur=t;cur>=0;cur=prev[cur]){out.push(navNodes[cur]);if(cur===s)break}
 out.push([x1,z1])
 return out.reverse()
}
function street(X,Z,minWidth=4){
 let dist=Infinity,name=''
 for(let r of grid.get(Math.floor(X/32)*10000+Math.floor(Z/32))||[]){
  if(r.w<minWidth)continue
  let dx=X-r.a,dz=Z-r.b,k=Math.max(0,Math.min(r.l,dx*r.u+dz*r.v))
  let d=hypot(dx-k*r.u,dz-k*r.v)-r.w/2
  if(d<dist){dist=d;name=r.name}
 }
 return {dist,name}
}
function allowed(X,Z){
 if(Math.max(abs(X),abs(Z))>960)return false
 let side=abs(Z-.055*X)
 if(abs(X)<10&&side>6.3&&side<15||hypot(X-161,Z-9)<8)return false
 return (X/48)**2+(Z/26)**2<1||street(X,Z).dist<.55
}
function canvas2d(n){
 let c=document.createElement('canvas');c.width=c.height=n;return c.getContext('2d')
}
function trace(c,p){
 c.beginPath();c.moveTo(...p[0])
 for(let i=1;i<p.length;i++)c.lineTo(...p[i])
}
function surface(ctx,size,y){
 const map=new T.CanvasTexture(ctx.canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=8
 const mat=size<10000?new T.MeshStandardMaterial({map,roughness:.84,metalness:0}):new T.MeshStandardMaterial({map,roughness:.94,metalness:0,envMapIntensity:.45})
 let plane=new T.Mesh(new T.PlaneGeometry(size,size),mat)
 plane.rotation.x=-pi/2;plane.position.y=y;plane.receiveShadow=true;scene.add(plane)
 return plane
}
const aerial=canvas2d(2048)
aerial.translate(1024,1024);aerial.scale(.032,.032)
aerial.fillStyle='#918969';aerial.fillRect(-32000,-32000,64000,64000)
for(let i=0;i<92000;i++){
 let a=rand()*55000-27500,b=rand()*53000-26500
 let urban=hypot(a,b)<18000||hypot(a+14500,b-14000)<7800
 aerial.fillStyle=(urban?['#aaa592','#88847a','#cab7a0','#807f70','#b19e86','#787e59']:['#a2906b','#727b4b','#827954','#b6a482'])[Math.floor(rand()*(urban?6:4))]
 aerial.fillRect(a,b,80+rand()*320,80+rand()*370)
}
for(let kind of [4,2,1,3,0])for(let [k,p] of city)if(k===kind){
 trace(aerial,p)
 if(k===4||k===2){aerial.fillStyle=k===4?'#556b42':'#547988';aerial.fill()}
 else{
  aerial.strokeStyle=k===1?'#496e80':k===3?'#777470':'#ddd0b4'
  aerial.lineWidth=k===1?225:k===3?120:38;aerial.stroke()
 }
}
const backdrop=surface(aerial,64000,-2)
const ground=canvas2d(4096)
ground.translate(2048,2048);ground.scale(2,2)
ground.fillStyle='#999869';ground.fillRect(-1024,-1024,2048,2048)
for(let kind of ['park','water'])for(let [k,p] of district)if(k===kind){
 trace(ground,p);ground.fillStyle=k==='water'?'#539190':'#7c9648';ground.fill()
}
for(let i=0;i<130000;i++){
 ground.fillStyle=i%2?'#fff6b115':'#263a1417';ground.fillRect(rand()*2048-1024,rand()*2048-1024,rand()*4,rand()*3)
}
ground.lineCap=ground.lineJoin='round'
for(let edge of [true,false])for(let [,p,w,n] of roads){
 trace(ground,p);ground.lineWidth=w+(edge?1.4:0)
 ground.strokeStyle=edge?'#d5ba95':w===16||n==='Kartavya Path'?'#ba9478':w<4?'#dac6a6':'#505358'
 ground.stroke()
}
ground.fillStyle='#bf997a';ground.beginPath();ground.ellipse(0,0,48,26,.055,0,pi*2);ground.fill()
ground.setLineDash([4,6]);ground.strokeStyle='#fff6da';ground.lineWidth=.32
for(let [,p,w,n] of roads)if(w>=7&&w!==16&&n!=='Kartavya Path'){trace(ground,p);ground.stroke()}
ground.setLineDash([])
// Procedural zebra crossings & stop bars at key approaches.
ground.fillStyle='#ece4cf'
for(const X of [-174,-46,56]){
 ground.save();ground.translate(X,X*.055);ground.rotate(Math.atan(.055))
 for(let j=-6;j<=6;j+=1.6)ground.fillRect(-1.4,j-.35,2.8,.65)
 ground.restore()
}
// Curb drainage grates along Kartavya Path.
ground.fillStyle='#24282e'
for(const s of [-1,1])for(let X=-162;X<-52;X+=18){
 ground.fillRect(X,X*.055+s*7.55-.22,.9,.44)
}
const terrain=surface(ground,2048,0)
finishGround(terrain)
const pathAngle=Math.atan(.055)
const lampGlowMat=new T.MeshStandardMaterial({color:0xffe6ab,emissive:0xffbe5c,emissiveIntensity:.25,roughness:.2})
const bulbGeo=new T.CylinderGeometry(.41,.41,.69,12)
const lampBulbs=[]
function avenue(X,Y,S,w,h,d,c){box(c,X,Y,X*.055+S,w,h,d,0,-pathAngle)}
for(let s of [-1,1]){
 for(let i=0;i<59;i++){
  let X=-166+i*2
  avenue(X,.085,8.3*s,2.02,.17,.52,i%2?0xe6c49d:0xab6950)
  if(i%10===0){
   let z=X*.055+s*9.6
   cyl(dark,X,2.45,z,.125,4.9,.125);cyl(dark,X,.4,z,.34,.8,.34)
   cyl(gold,X,4.74,z,.27,.12,.27)
   const bMesh=new T.Mesh(bulbGeo,lampGlowMat);bMesh.position.set(X,5.12,z);world.add(bMesh);lampBulbs.push(bMesh)
   cyl(dark,X,4.78,z,.51,.08,.51)
   cyl(dark,X,5.49,z,.59,.071,.59)
   part(cone,dark,X,5.6,z,.62,.188,.62)
   orb(gold,X,5.746,z,.115,.154,.115)
   for(let ring=0;ring<4;ring++)cyl(dark,X+.203*cos(ring*pi/2),5.12,z+.203*sin(ring*pi/2),.029,.73,.029)
   for(let y of [.14,.77,.88,4.56])cyl(0x775636,X,y,z,y>4?.21:.37,.05,y>4?.21:.37)
   flag(X+2,5.1,z+s*1.8,.63)
  }
  if(i%2===0){
   avenue(X,.4,s*11.4,4.1,.8,1.3,0x45612a)
   for(let f=0;f<8;f++)orb(f%3?0xea821e:0xffbf29,X+rand()*4-2,.84,X*.055+s*11.4+rand()-.5,.21,.24,.19)
  }
 }
 // Pedestrian bollards, planters, dustbins, utility boxes & boundary posts along Kartavya Path.
 for(let X=-48;X<=-38;X+=2.5){
  let z=X*.055+s*8.2
  cyl(dark,X,.42,z,.13,.84,.13);orb(gold,X,.87,z,.15,.14,.15)
 }
 for(let X=-160;X<=-60;X+=24){
  const z=X*.055+s*9.3
  box(0x2d6a4f,X,.38,z,.46,.76,.46);box(0x88929b,X+1.2,.48,z,.5,.96,.38)
  box(0xb98258,X-1.5,.28,z,.9,.56,.7);orb(0x4f7c34,X-1.5,.68,z,.75,.45,.6)
 }
 for(let i=0;i<17;i++)tree(-156+i*7.1,(-156+i*7.1)*.055+s*(17+rand()*3),i%3===0?1:0)
}
// Central Secretariat / Kartavya Path DMRC Metro Entrance Canopy.
{
 const mx=-474,mz=-39.5
 box(0x1b4d89,mx,3.2,mz,6.4,.35,4.2,0,-pathAngle)
 box(0xcfd6dc,mx,1.6,mz-1.9,6.2,3.2,.18,0,-pathAngle)
 for(const dx of [-2.8,2.8])cyl(0xb0b8c0,mx+dx,1.6,mz+1.8,.12,3.2,.12)
 box(0x2c343d,mx,.4,mz,5.4,.8,3.2,0,-pathAngle)
 roadSign(mx,mz+2.3,-pathAngle,'M  METRO · मेट्रो')
}
// Heritage directional road signs & bus shelters outside the carriageway.
function roadSign(x,z,ry,title){
 cyl(dark,x,1.6,z,.09,3.2,.09)
 const c=canvas2d(256);c.fillStyle='#135846';c.fillRect(0,0,256,128)
 c.strokeStyle='#eef3ee';c.lineWidth=6;c.strokeRect(8,8,240,112)
 c.fillStyle='white';c.font='bold 34px Arial';c.textAlign='center';c.fillText(title,128,76,220)
 const m=new T.Mesh(new T.BoxGeometry(1.7,.85,.06),new T.MeshStandardMaterial({map:new T.CanvasTexture(c.canvas),roughness:.5}))
 m.position.set(x,2.8,z);m.rotation.y=ry;m.castShadow=true;world.add(m)
}
roadSign(-152,-17.8,pi/2,'INDIA GATE  ↑')
roadSign(104,17.2,-pi/2,'WAR MEMORIAL  ↑')
function busStop(x,z,ry){
 const g=new T.Group();g.position.set(x,0,z);g.rotation.y=ry;world.add(g)
 const m=new T.MeshStandardMaterial({color:0x1b6645,roughness:.45,metalness:.3})
 const roof=new T.Mesh(new T.BoxGeometry(4.4,.14,1.7),m);roof.position.y=2.6;roof.castShadow=true;g.add(roof)
 const back=new T.Mesh(new T.BoxGeometry(4.2,1.9,.08),new T.MeshStandardMaterial({color:0x27404e,roughness:.15,metalness:.7}));back.position.set(0,1.3,-.72);g.add(back)
 for(const sx of [-1.9,1.9]){const p=new T.Mesh(new T.CylinderGeometry(.06,.06,2.6,8),m);p.position.set(sx,1.3,-.72);p.castShadow=true;g.add(p)}
 const seat=new T.Mesh(new T.BoxGeometry(3.2,.12,.55),new T.MeshStandardMaterial({color:0x8a5230,roughness:.75}));seat.position.set(0,.52,-.38);g.add(seat)
}
busStop(-105,5.5,0);busStop(186,-19.5,pi)
// Traffic signals at C-Hexagon approaches.
const signalGroups=[]
const sigRed=new T.MeshStandardMaterial({color:0x550808,emissive:0xff2010,emissiveIntensity:1.6,roughness:.2})
const sigGreen=new T.MeshStandardMaterial({color:0x084518,emissive:0x18e050,emissiveIntensity:.1,roughness:.2})
for(const [sx,sz,ry] of [[-170,-18,pi/2],[130,36,0],[182,-28,pi]]){
 cyl(dark,sx,2.9,sz,.14,5.8,.14);box(dark,sx,5.2,sz,.48,1.3,.42,0,ry)
 const rOrb=new T.Mesh(new T.SphereGeometry(.13,10,8),sigRed),gOrb=new T.Mesh(new T.SphereGeometry(.13,10,8),sigGreen)
 rOrb.position.set(sx+sin(ry)*.22,5.5,sz+cos(ry)*.22);gOrb.position.set(sx+sin(ry)*.22,4.9,sz+cos(ry)*.22)
 world.add(rOrb,gOrb);signalGroups.push([rOrb,gOrb])
}
// Two overlapping layers of clipped leaves under the flower beds.
for(let side of [-1,1])for(let j=0;j<204;j++){
 const a=-167+j*.592
 for(let q=0;q<2;q++){
  const tint=q===0?0xc7df85:0xa2c36e
  part(leafCard,tint,a,.45+.05*sin(7*j),a*.055+(10.71+.37*q)*side,1.47,1.12,1,q*1.43,-pathAngle,sin(j)*.24)
 }
}
for(let i=0;i<circuit;i+=3){
 const [a,b,y]=along(i)
 for(let s of [-1,1]){
  let [X,Z]=along(i,s*6)
  box(white,X,.019,Z,.16,.027,1.45,0,y)
 }
 if(i%36===0){
  let [X,Z]=along(i,11)
  if(street(X,Z).dist>1){cyl(dark,X,3.6,Z,.16,7.2,.16);orb(white,X,7.3,Z,.72,.48,.72)}
 }
}
finish()
// Spatial world chunks (260 m grid) stream buildings & switch tree foliage to crossed billboard impostors at distance.
const worldChunks=new Map()
function getChunk(wx,wz){
 const cx=Math.floor(wx/260),cz=Math.floor(wz/260),key=cx*100+cz
 if(!worldChunks.has(key)){
  const group=new T.Group(),treeDetail=new T.Group(),treeImp=new T.Group()
  treeImp.visible=false
  group.add(treeDetail,treeImp)
  world.add(group)
  worldChunks.set(key,{group,treeDetail,treeImp,bldg:null,lodNear:true,cx:cx*260+130,cz:cz*260+130})
 }
 return worldChunks.get(key)
}
let pixels=ground.getImageData(0,0,4096,4096).data
const treeBuckets=new Map()
for(let i=0;i<2300;i++){
 let a=rand()*1960-980,b=rand()*1960-980
 if(abs(b-.055*a)<25||street(a,b,1).dist<6||hypot(a-346,b-18)<75)continue
 const index=Math.floor(2048+a*2)+4096*Math.floor(2048+b*2)
 if(pixels[4*index+2]<120){
  const key=Math.floor(a/260)*100+Math.floor(b/260)
  if(!treeBuckets.has(key))treeBuckets.set(key,[])
  treeBuckets.get(key).push([a,b,i%3])
 }
}
for(const [key,list] of treeBuckets){
 const cx=Math.floor(key/100)*260+130,cz=(key%100)*260+130
 const ch=getChunk(cx,cz)
 for(const [tx,tz,sp] of list)tree(tx,tz,sp)
 finish(ch.treeDetail)
 for(const [tx,tz,sp] of list){
  const h=9.5+(sp===1?2.5:0)
  part(branch,0xffffff,tx,h*.22,tz,.48,h*.44,.48)
  const shade=sp===1?0x5c8b3f:sp===2?0x6c9c4a:0x639244
  part(leafCard,shade,tx,h*.64,tz,h*.72,h*.65,1,0,.2,0)
  part(leafCard,shade,tx,h*.64,tz,h*.72,h*.65,1,0,pi/2+.2,0)
 }
 finish(ch.treeImp)
 ch.treeImp.children.forEach(m=>{m.castShadow=false})
}
treeBuckets.clear()
pixels=null
// Group nearby buildings into modular architectural chunks (Lutyens sandstone vs commercial market kits).
const blocks=new Map()
for(let [kind,p,h] of district)if(kind==='building'){
 const [a,b]=p[0]
 if(abs(a)>1024||abs(b)>1024||hypot(a-155,b)<350)continue
 const bh=h||5+rand()*10
 const shape=new T.Shape(p.map(([X,Z])=>new T.Vector2(X,-Z)))
 const geo=new T.ExtrudeGeometry(shape,{depth:bh,bevelEnabled:false})
 geo.rotateX(-pi/2)
 const key=Math.floor(a/260)*100+Math.floor(b/260)
 if(!blocks.has(key))blocks.set(key,{position:[],normal:[],color:[],ax:a,az:b,props:[]})
 const lutyens=abs(a)<560&&abs(b)<560
 const palette=lutyens?[0xd9b388,0xc9966b,0xe5cfa8]:[0xd5bd9e,0xb89f86,0xc9b49c,0x9fa7ae]
 const chunk=blocks.get(key),tint=new T.Color(palette[Math.floor(rand()*palette.length)])
 for(let k of ['position','normal'])for(let value of geo.attributes[k].array)chunk[k].push(value)
 for(let j=0;j<geo.attributes.position.count;j++)chunk.color.push(tint.r,tint.g,tint.b)
 // Deterministic rooftop water tanks, AC units & ground shop awnings.
 if(chunk.props.length<24){
  chunk.props.push([a,bh,b,lutyens])
 }
 geo.dispose()
}
const facade=new T.MeshStandardMaterial({vertexColors:true,roughness:.86,metalness:.04})
facade.onBeforeCompile=shader=>{
 shader.uniforms.uNight=uNight
 shader.vertexShader='varying vec3 loc;varying vec3 axis;\n'+shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n loc=position;axis=normal;')
 shader.fragmentShader='uniform float uNight;\nvarying vec3 loc;varying vec3 axis;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
  #include <color_fragment>
  float isPane=0.,litWin=0.;
  float heightAO=mix(.70,1.,smoothstep(0.,4.5,loc.y));
  diffuseColor.rgb*=heightAO;
  if(abs(axis.y)<.1){
   vec2 gridPos=vec2(dot(loc.xz,vec2(axis.z,-axis.x))*.31,loc.y*.28);
   vec2 pane=fract(gridPos);
   if(pane.y>.88)diffuseColor.rgb*=.60;
   if(loc.y<3.2&&pane.y>.75)diffuseColor.rgb*=vec3(.78,.42,.32);
   if(pane.x>.18&&pane.x<.82&&pane.y>.23&&pane.y<.79){
    isPane=1.-step(.48,pane.x)*step(pane.x,.52);
    vec2 cell=floor(gridPos);
    litWin=isPane*step(.64,fract(sin(dot(cell,vec2(12.98,78.23)))*43758.5))*uNight;
    diffuseColor.rgb=mix(vec3(.04,.068,.09),vec3(.28),step(.48,pane.x)*step(pane.x,.52));
   }
  }else if(axis.y>.5){diffuseColor.rgb*=.85;}
 `).replace('#include <roughnessmap_fragment>',`
  #include <roughnessmap_fragment>
  roughnessFactor=mix(roughnessFactor,.10,isPane);
 `).replace('#include <metalnessmap_fragment>',`
  #include <metalnessmap_fragment>
  metalnessFactor=mix(metalnessFactor,.78,isPane);
 `).replace('#include <emissivemap_fragment>',`
  #include <emissivemap_fragment>
  totalEmissiveRadiance+=vec3(1.1,.78,.42)*litWin*1.65;
 `)
}
for(const chunk of blocks.values()){
 const geo=new T.BufferGeometry()
 for(let name of ['position','normal','color'])geo.setAttribute(name,new T.Float32BufferAttribute(chunk[name],3))
 const m=new T.Mesh(geo,facade);m.castShadow=m.receiveShadow=true
 const ch=getChunk(chunk.ax,chunk.az)
 ch.group.add(m);ch.bldg=m
 for(const [px,py,pz,lut] of chunk.props){
  if(!lut){
   cyl(0x28323c,px,py+.7,pz,1.4,1.4,1.4)
   box(0xc8cdd2,px+1.8,py+.35,pz+1.2,.9,.7,.6)
  }else{
   box(0xecd2a0,px,py+.35,pz,4.2,.7,4.2)
  }
 }
 finish(ch.group)
}
blocks.clear()
let activeChunks=worldChunks.size
function updateChunks(){
 const leadX=camera.position.x+sin(yaw)*Math.min(120,abs(speed)*4)
 const leadZ=camera.position.z-cos(yaw)*Math.min(120,abs(speed)*4)
 let count=0
 for(const c of worldChunks.values()){
  const d=Math.min(hypot(c.cx-camera.position.x,c.cz-camera.position.z),hypot(c.cx-leadX,c.cz-leadZ))
  const vis=d<drawDist
  c.group.visible=vis
  if(vis){
   count++
   const thr=c.lodNear?Math.min(340,drawDist*.62):Math.min(305,drawDist*.56)
   c.lodNear=d<thr
   c.treeDetail.visible=c.lodNear
   c.treeImp.visible=!c.lodNear
   if(c.bldg)c.bldg.castShadow=d<220
  }
 }
 activeChunks=count
}

const gate=new T.Group()
gate.rotation.y=-pi/2-pathAngle
gate.scale.set(1.05,1.55,1.55);world.add(gate)
const stone=0xd3a87c,trim=0xecd2a0,rust=0x995137
function arch(x,y,z,r,depth,c){
 for(let i=0;i<24;i++){
  let a=pi*(i+.5)/24
  box(c,x+r*cos(a),y+r*sin(a),z,r*.15,1.3,depth,0,0,a-pi/2)
 }
}
for(let s of [-1,1]){
 box(stone,9*s,9,0,7,18,10)
 for(let h of [1,3,11,17,18])box(h===1?rust:trim,9*s,h,0,7.7,h===1?2:.56,10.7)
 for(let j of [-1,1]){
  box(trim,9*s+2.4*j,9,0,.55,14,10.6)
  cyl(trim,9*s,15,5.15*j,2.6,.45,2.6,pi/2)
 }
}
arch(0,11,0,6.1,10.9,trim)
for(let i=-11;i<=11;i++){
 let bottom=11+Math.sqrt(36-(i*.5)**2)
 box(stone,i*.5,(bottom+18)/2,0,.52,18-bottom,10)
}
for(let [h,w,d,b,c] of [[19,26,11,2,stone],[20.3,28,12,.8,trim],[22,24,10,3,stone],[23.7,26,11,.6,trim],[25,19,8,2,stone],[26.2,21,9,.6,trim]])box(c,0,h,0,w,b,d)
for(let i=-8;i<=8;i++)box(trim,i*1.4,19.6,0,.6,.55,11.5)
sign('I N D I A',0,22,5.04,6,1.6,'#b87747')
for(let s of [-1,1]){
 for(let i=0;i<14;i++)box(0xb57a52,9*s,4+i*.92,0,7.09,.035,10.12)
 for(let i=0;i<5;i++)box(0xd69861,9*s,10+i*.28,0,3.2,.04,10.22)
}
cyl(stone,0,26.6,0,6,.45,6);cyl(trim,0,26.94,0,7,.27,7)

sign('I N D I A',0,22,-5.04,6,1.6,'#b87747',pi)
for(let s of [-1,1]){
 for(let side of [-1,1]){
  for(let i=0;i<3;i++)cyl([rust,stone,trim][i],9*s,15,(5.39+i*.038)*side,2.42-i*.33,.078,2.42-i*.33,pi/2)
  for(let i=0;i<34;i++)box(0xa87050,9*s,5+i*.235,side*5.1,3.8,.049,.058)
 }
 for(let i=0;i<8;i++)box(i%2?stone:trim,9*s,1.9+i*.104,0,8.3-i*.135,.108,11.6-i*.128)
}
finish(gate)
const sandstone=new T.MeshStandardMaterial({map:maps.stone,color:0xf8f0e2,roughness:.84,metalness:.02,envMapIntensity:.75})
sandstone.onBeforeCompile=shader=>{
 shader.vertexShader='varying vec3 rockPos;varying vec3 rockAxis;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
  #include <begin_vertex>
  rockPos=(instanceMatrix*vec4(position,1.)).xyz;
  rockAxis=normalize(mat3(instanceMatrix)*normal);
 `)
 shader.fragmentShader='varying vec3 rockPos;varying vec3 rockAxis;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
  vec2 st=abs(rockAxis.y)>.75?rockPos.xz:vec2(abs(rockAxis.x)>.75?rockPos.z:rockPos.x,rockPos.y);
  vec2 stoneUv=st/vec2(3.,2.4);
  vec3 blockSample=texture2D(map,stoneUv).rgb;
  float plinthAO=mix(.74,1.,smoothstep(0.,2.6,rockPos.y));
  float archShade=1.-.26*smoothstep(10.,17.2,rockPos.y)*(1.-smoothstep(4.5,7.2,abs(rockPos.x)))*smoothstep(-.2,.6,-rockAxis.y);
  diffuseColor.rgb*=(.52+blockSample*1.18)*plinthAO*archShade;
 `).replace('#include <normal_fragment_maps>',`
  #include <normal_fragment_maps>
  float h0=dot(blockSample,vec3(.333));
  float hx=dot(texture2D(map,stoneUv+vec2(.009,0.)).rgb,vec3(.333));
  float hy=dot(texture2D(map,stoneUv+vec2(0.,.009)).rgb,vec3(.333));
  vec3 bumpLocal=abs(rockAxis.y)>.75?vec3(h0-hx,0.,h0-hy):abs(rockAxis.x)>.75?vec3(0.,h0-hy,h0-hx):vec3(h0-hx,h0-hy,0.);
  normal=normalize(normal+mat3(viewMatrix)*bumpLocal*1.45);
 `)
}
gate.traverse(m=>{if(m.isInstancedMesh)m.material=sandstone})

const canopy=new T.Group()
world.add(canopy)
for(let i=0;i<3;i++)box(i===0?rust:stone,161,.35+i*.32,9,17.5-i*1.6,.68,17.5-i*1.6)
for(let i=0;i<4;i++){
 let a=pi/4+i*pi/2,X=161+cos(a)*5.8,Z=9+sin(a)*5.8
 cyl(stone,X,8,Z,1.45,15.5,1.45);cyl(trim,X,1.3,Z,2.3,1.6,2.3);cyl(trim,X,15.2,Z,2.5,1.6,2.5)
}
box(stone,161,16.1,9,13.2,1.5,13.2);box(trim,161,17,9,14.8,.55,14.8)
box(rust,161,15.3,9,15.8,.38,15.8)
cyl(stone,161,18.1,9,11.2,2.1,11.2);orb(stone,161,19.4,9,11.2,10.2,11.2);cyl(trim,161,24.4,9,.65,3.2,.65)
orb(gold,161,26.1,9,.9,1.2,.9)
finish(canopy)
canopy.traverse(m=>{if(m.isInstancedMesh){m.material=sandstone;m.castShadow=true}})
// Warm uplights inside India Gate arch & Bose Canopy (activated smoothly at Sunset/Night).
const gateGlow=new T.PointLight(0xffa94a,0,58,1.5)
gateGlow.position.set(0,3.5,0);world.add(gateGlow)
const canopyGlow=new T.PointLight(0xffb860,0,40,1.5)
canopyGlow.position.set(161,3.5,9);world.add(canopyGlow)
// Dark bronze statue silhouette beneath the Bose Canopy.
box(dark,161,2.3,9,2.4,2.6,2.4)
cyl(dark,161,4.8,9,1.15,2.4,1.15);orb(dark,161,6.35,9,.95,1.1,.95)
// National War Memorial concentric stepped sandstone plaza & obelisk.
for(let i=0;i<4;i++)cyl(i%2?0xb86646:stone,346,.28+i*.42,19,108-i*21,.5,108-i*21)
for(let i=0;i<12;i++){
 const a=i*pi/6;cyl(stone,346+cos(a)*28,2.2,19+sin(a)*28,1.1,4.4,1.1)
}
part(cone,stone,346,9.5,19,4.2,19,4.2)
orb(0xff9b35,346,2.5,24,.7,.9,.7)
// Additional Priority Delhi Landmarks at real OSM locations (chunked cleanly).
function lutyensPalace(lx,lz,w,h,d,domeR){
 const g=getChunk(lx,lz).group
 box(trim,lx,h/2,lz,w,h,d)
 box(rust,lx,1.2,lz,w+1.2,2.4,d+1.2)
 box(stone,lx,h+.5,lz,w+1.4,.9,d+1.4)
 for(let s=-2;s<=2;s++)cyl(trim,lx+s*(w*.18),h*.45,lz+d*.52,.55,h*.9,.55)
 if(domeR){cyl(stone,lx,h+1.5,lz,domeR*1.4,2.2,domeR*1.4);orb(trim,lx,h+3.2,lz,domeR*1.3,domeR*1.1,domeR*1.3)}
 finish(g)
}
lutyensPalace(92,-465,42,14,24,6)     // Baroda House (Tilak Marg)
lutyensPalace(-442,165,36,16,22,0)    // Vanijya Bhawan (Akbar / Man Singh Rd)
lutyensPalace(413,471,44,13,26,5.5)   // Jaipur House / NGMA
lutyensPalace(-897,195,48,17,28,0)    // Vigyan Bhavan
// Sher Shah Suri Gate (Mughal red sandstone gateway at 915, 497).
{
 const sg=getChunk(915,497).group
 box(rust,915,7.5,497,18,15,8);box(trim,915,15.4,497,19,.8,8.8)
 for(const sx of [-9.2,9.2]){cyl(rust,915+sx,8,497,4.2,16,4.2);orb(trim,915+sx,17.2,497,3.4,2.8,3.4)}
 arch(915,7.5,497,4.2,8.4,trim)
 finish(sg)
}
finish()
const bike=new T.Group(),rider=new T.Group(),machine=new T.Group(),torso=new T.Group()
scene.add(bike);bike.add(rider);rider.add(machine,torso)
const metal=0xb1babd,paint=0x12382c,brass=0xe9b762,leather=0x49291b
function tyre(x,y,z,r){
 cyl(0x10141a,x,y,z,r,.23,r,0,0,pi/2)
 cyl(metal,x,y,z,r*.68,.24,r*.68,0,0,pi/2)
 cyl(dark,x,y,z,r*.52,.25,r*.52,0,0,pi/2)
}
const smooth=new T.SphereGeometry(.5,20,12)
const oval=(...args)=>part(smooth,...args)
function rod(c,a,b,r){
 const dir=new T.Vector3().subVectors(b,a)
 const mid=a.clone().lerp(b,.5)
 let e=new T.Euler().setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),dir.clone().normalize()))
 cyl(c,mid.x,mid.y,mid.z,r,dir.length(),r,e.x,e.y,e.z)
}
const V=(...p)=>new T.Vector3(...p)
// A separate material for metal keeps chrome highlights off the saddle and rubber.
const brightwork=new T.MeshStandardMaterial({
 color:0xf4f7fb,metalness:canPMREM?.92:.78,roughness:canPMREM?.11:.20,envMap:fallbackEnv,envMapIntensity:canPMREM?1.55:2.2
})
const enamel=new T.MeshPhysicalMaterial({metalness:.22,roughness:.20,clearcoat:1,clearcoatRoughness:.06,envMap:fallbackEnv,envMapIntensity:1.5})
const saddleMat=new T.MeshStandardMaterial({map:maps.leather,bumpMap:maps.leather,bumpScale:.014,roughness:.58,metalness:.04,envMapIntensity:.75})
saddleMat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>','diffuseColor.rgb*=1.7+texture2D(map,vMapUv*2.).rrr*2.4;')}
const tyreMat=new T.MeshStandardMaterial({roughness:.84,metalness:.04,envMapIntensity:.45})
const softSteel=new T.MeshStandardMaterial({roughness:.44,metalness:.52,envMapIntensity:.95})
function finishBike(parent){
 for(const [g,items] of batch){
  const byMaterial=new Map()
  for(const item of items){
   const c=item[1].getHex()
   const mat=c===metal?brightwork:(c===paint||c===brass||c===0xff841b||c===0x821e16)?enamel:(c===leather||c===0x543428)?saddleMat:c===0x10141a?tyreMat:softSteel
   if(!byMaterial.has(mat))byMaterial.set(mat,[])
   byMaterial.get(mat).push(item)
  }
  for(const [mat,parts] of byMaterial){
   const mesh=new T.InstancedMesh(g,mat,parts.length)
   parts.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)})
   mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh)
  }
 }
 batch.clear()
}
function curvePipe(parent,points,r,mat){
 const tube=new T.TubeGeometry(new T.CatmullRomCurve3(points),32,r,8,false)
 const mesh=new T.Mesh(tube,mat);mesh.castShadow=mesh.receiveShadow=true
 parent.add(mesh)
 return mesh
}
const piping=new T.MeshStandardMaterial({color:0xe5b458,metalness:.86,roughness:.20,envMap:fallbackEnv,envMapIntensity:1.3})

const softRubber=new T.MeshStandardMaterial({color:0x16171b,roughness:.85,metalness:.02,envMapIntensity:.45})
const wheels=[]
const chassis=new T.Group(),fork=new T.Group()
machine.add(chassis,fork)
fork.position.set(0,.94,-.47)
for(let s of [-1,1]){
 const hub=new T.Group()
 hub.position.set(0,.342,.695*s)
 machine.add(hub);wheels.push(hub)
 for(let [r,d,c] of [[.279,.063,0x111315],[.225,.016,metal],[.147,.009,metal]]){
  let m=new T.Mesh(new T.TorusGeometry(r,d,12,56),r>.26?softRubber:brightwork)
  m.rotation.y=pi/2;m.castShadow=m.receiveShadow=true;hub.add(m)
 }
 for(let i=0;i<36;i++){
  let a=i*pi/18
  rod(metal,V(i%2?.04:-.04,.065*cos(a+.32),.065*sin(a+.32)),V(0,.225*cos(a),.225*sin(a)),.006)
 }
 cyl(metal,0,0,0,.145,.18,.145,0,0,pi/2)
 if(s<0){cyl(metal,.076,0,0,.32,.016,.32,0,0,pi/2);cyl(dark,.076,0,0,.18,.02,.18,0,0,pi/2)}
 finishBike(hub)
}
function mudguard(side,parent){
 const points=[]
 for(let i=0;i<=40;i++){
  let a=-1.18+i*.06
  points.push(V(0,.342+.371*cos(a),side*.695+.371*sin(a)))
 }
 const g=new T.TubeGeometry(new T.CatmullRomCurve3(points),44,.086,16,false)
 // Flatten the radial section into a pressed fender, keeping its full width.
 const p=g.attributes.position
 for(let i=0;i<p.count;i++){
  let y=p.getY(i)-.342,z=p.getZ(i)-side*.695
  const k=(.372+(hypot(y,z)-.372)*.23)/hypot(y,z)
  p.setXYZ(i,p.getX(i),.342+y*k,side*.695+z*k)
 }
 g.computeVertexNormals()
 const fender=new T.Mesh(g,new T.MeshPhysicalMaterial({color:paint,metalness:.32,roughness:.19,clearcoat:1,clearcoatRoughness:.06,envMap:fallbackEnv,envMapIntensity:1.3}))
 fender.castShadow=fender.receiveShadow=true
 parent.add(fender)
}
mudguard(1,chassis)
const steering=new T.Group()
steering.position.copy(fork.position).negate();fork.add(steering)
steering.add(wheels[0])
mudguard(-1,steering)
for(let s of [-1,1]){
 rod(metal,V(.105*s,.34,-.695),V(.105*s,.99,-.45),.052)
 rod(paint,V(.105*s,.72,-.553),V(.105*s,.99,-.45),.071)
 rod(metal,V(0,1,-.47),V(.387*s,1.07,-.355),.028)
 cyl(dark,.338*s,1.07,-.355,.046,.142,.046,0,0,pi/2)
 rod(metal,V(.29*s,1.07,-.355),V(.375*s,1.28,-.415),.014)
 cyl(metal,.375*s,1.28,-.414,.118,.04,.118,pi/2)
 cyl(glass,.375*s,1.28,-.39,.105,.01,.105,pi/2)
 rod(metal,V(.09*s,.88,-.51),V(.164*s,.88,-.575),.021)
 oval(0xff841b,.164*s,.88,-.575,.075,.075,.079)
}
cyl(metal,0,.95,-.575,.234,.158,.234,pi/2)
cyl(0xfff1c4,0,.95,-.66,.208,.022,.208,pi/2)
box(paint,0,.94,-.47,.236,.122,.1)
for(let s of [-1,1]){
 // Brake, clutch and throttle runs terminate under the steering head.
 curvePipe(steering,[V(.31*s,1.08,-.35),V(.23*s,1.005,-.52),V(.12*s,.91,-.57),V(.072*s,.83,-.43)],.007,softRubber)
 rod(metal,V(.284*s,1.06,-.366),V(.39*s,1.055,-.435),.012)
 oval(metal,.39*s,1.055,-.435,.024,.024,.024)
 for(let i=0;i<4;i++)cyl(metal,.104*s,.4+.033*i,-.671+.012*i,.064,.009,.064,.36)
}
cyl(paint,0,1.067,-.481,.149,.081,.149,.33)
cyl(metal,0,1.105,-.468,.156,.015,.156,.33)
cyl(dark,0,1.117,-.464,.129,.01,.129,.33)
// Twin-pod chrome instrument cluster & caliper.
cyl(metal,-.042,1.125,-.43,.09,.042,.09,.48)
cyl(dark,-.042,1.142,-.422,.072,.01,.072,.48)
cyl(metal,.052,1.118,-.43,.064,.035,.064,.48)
cyl(dark,.052,1.132,-.424,.048,.01,.048,.48)
box(gold,-.096,.48,-.65,.04,.09,.07)
cyl(dark,0,.95,-.661,.217,.021,.217,pi/2)
cyl(metal,0,.95,-.676,.205,.013,.205,pi/2)
const headLens=new T.Mesh(smooth,new T.MeshPhysicalMaterial({color:0xfff1d4,emissive:0xffcf79,emissiveIntensity:1.9,roughness:.06,clearcoat:1}))
headLens.scale.set(.193,.193,.056);headLens.position.set(0,.95,-.683);steering.add(headLens)
const headBeam=new T.SpotLight(0xffe1ad,3.4,24,.44,.88,1.4)
headBeam.position.set(0,.94,-.70)
headBeam.target.position.set(0,.1,-7.5)
steering.add(headBeam,headBeam.target)
finishBike(steering)

for(let s of [-1,1]){
 const p=.108*s
 rod(dark,V(.14*s,.34,.695),V(.14*s,.69,.45),.053)
 rod(paint,V(p,.34,.695),V(p,.32,.04),.065)
 rod(paint,V(p,.32,.04),V(p,.74,.09),.057)
 rod(paint,V(p,.7,.48),V(p,.74,.09),.057)
 rod(paint,V(p,.705,.44),V(p,.33,.02),.045)
 rod(paint,V(p,.32,.04),V(p,.31,-.244),.05)
 rod(paint,V(p,.31,-.244),V(.045*s,.95,-.44),.049)
 rod(metal,V(p,.685,.445),V(.094*s,.629,.91),.024)
 rod(metal,V(.096*s,.342,.698),V(.088*s,.63,.91),.016)
 rod(metal,V(.06*s,.655,.922),V(.155*s,.655,.926),.024)
 oval(0xff841b,.157*s,.657,.932,.075,.075,.079)
 for(let i=0;i<9;i++)cyl(metal,.14*s,.4+i*.028,.652-i*.019,.076,.012,.076,-.61)
 cyl(metal,.124*s,.375,0,.253,.1,.253,0,0,pi/2)
 cyl(dark,.19*s,.3,-.12,.046,.18,.046,0,0,pi/2)
 oval(paint,.14*s,.56,.26,.124,.248,.338)
 oval(brass,.183*s,.765,-.215,.021,.137,.242)
 oval(0x821e16,.191*s,.765,-.215,.018,.101,.18)
}
box(paint,0,.54,.16,.24,.356,.408)
box(paint,0,.702,.366,.247,.103,.667)
box(dark,0,.61,.922,.14,.158,.053)
box(dark,0,.568,.95,.18,.088,.067)
box(metal,0,.655,.944,.166,.124,.062)

for(let i=0;i<9;i++)box(i%2?dark:metal,0,.434+i*.024,-.156,.279,.021,.225)
oval(paint,0,.769,-.208,.405,.343,.572,-.17)
oval(leather,0,.77,.389,.36,.15,.8)
for(let i=0;i<12;i++)oval(0x543428,0,.797,.114+i*.048,.316,.092,.077)
cyl(metal,.196,.26,.515,.119,.96,.119,pi/2)
cyl(dark,.196,.26,1,.092,.02,.092,pi/2)


box(dark,0,.565,.989,.195,.108,.014)
rod(paint,V(0,.627,.926),V(0,.549,.989),.076)
box(paint,0,.72,.622,.195,.087,.242)
for(let s of [-1,1]){
 for(let i=0;i<8;i++){
  const a=i*pi/4
  cyl(0x706964,.177*s,.375+.1*cos(a),.1*sin(a),.017,.02,.017,0,0,pi/2)
 }
 cyl(metal,s*.177,.375,0,.165,.014,.165,0,0,pi/2)
 cyl(0x4e5358,s*.186,.375,0,.126,.006,.126,0,0,pi/2)
 cyl(metal,s*.191,.375,0,.113,.007,.113,0,0,pi/2)
 // Elliptical pinstriping follows the tank curvature.
 let line=[]
 for(let i=0;i<=44;i++){
  const a=2*pi*i/44
  const y=.117*sin(a),z=.215*cos(a)
  const side=.205*Math.sqrt(1-(y/.1715)**2-(z/.286)**2)
  line.push(V(s*side,.769+y*.986+z*.169,-.208+z*.986-y*.169))
 }
 curvePipe(chassis,line,.004,piping)
 rod(metal,V(.145*s,.685,.48),V(.152*s,.83,.678),.019)
 cyl(metal,.146*s,.828,.671,.022,.31,.022,pi/2)
 for(let i=0;i<8;i++)oval(brass,s*.15,.753,.23+i*.047,.016,.015,.015)
 oval(0x483221,.121*s,.746,.228,.045,.097,.07)
 cyl(metal,.144*s,.724,.221,.031,.023,.031,0,0,pi/2)
}
cyl(metal,0,.937,-.259,.092,.026,.092,-.17)
cyl(0x575455,0,.951,-.261,.073,.011,.073,-.17)
cyl(metal,0,.829,.815,.022,.305,.022,0,0,pi/2)
cyl(metal,.196,.26,.98,.126,.054,.126,pi/2)
cyl(metal,.196,.26,.16,.125,.032,.125,pi/2)
cyl(0x39373a,.196,.26,1.009,.095,.01,.095,pi/2)
cyl(0x0a0b0c,.196,.26,1.016,.064,.007,.064,pi/2)
curvePipe(chassis,[V(.135,.505,-.256),V(.158,.467,-.344),V(.184,.263,-.31),V(.196,.26,.093)],.033,brightwork)
cyl(metal,0,.67,.991,.141,.04,.141,pi/2)
finishBike(chassis)
const lamp=new T.Mesh(new T.CylinderGeometry(.059,.059,.04,32),new T.MeshPhysicalMaterial({color:0xc20e04,emissive:0xff1a05,roughness:.10,clearcoat:1}))
lamp.rotation.x=pi/2
lamp.position.set(0,.67,1.024);chassis.add(lamp)
const plate=canvas2d(256)
plate.fillStyle='#fff9e6';plate.fillRect(0,0,256,256);plate.fillStyle='#181b1b'
plate.font='bold 72px Arial';plate.textAlign='center'
plate.fillText('DL 3S',128,103);plate.fillText('0350',128,201)
const badge=new T.Mesh(new T.PlaneGeometry(.183,.093),new T.MeshStandardMaterial({map:new T.CanvasTexture(plate.canvas),color:0xe5ddc0,roughness:.58,metalness:.1}))
badge.position.set(0,.565,1);chassis.add(badge)

const jacket=0x8d5834,denim=0x486b92
oval(denim,0,.018,0,.348,.21,.287)
// Build each garment from tapered elliptical sections. Wrinkle amplitude falls
// near the joins so fabric remains attached as the elbows and knees bend.
function tailoring(rows,folds=0){
 const pos=[],uv=[],index=[],n=24
 rows.forEach(([y,rx,rz,shift=0],i)=>{
  for(let j=0;j<=n;j++){
   const a=j*2*pi/n
   const f=1+folds*sin(i*2.83+sin(a*2))*sin(i*pi/(rows.length-1))
   pos.push(rx*f*cos(a),y,rz*f*sin(a)+shift)
   uv.push(j/n,i/(rows.length-1))
   const k=i*(n+1)+j
   if(i&&j)index.push(k-n-2,k-1,k,k-n-2,k,k-n-1)
  }
 })
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(index);g.computeVertexNormals()
 return g
}
const coat=tailoring([
 [.042,.176,.134],[.071,.192,.143],[.096,.185,.138],[.113,.188,.143],
 [.153,.194,.145,-.005],[.187,.189,.142,-.012],[.217,.194,.146,-.016],
 [.259,.185,.137,-.025],[.314,.199,.147,-.039],[.404,.221,.154,-.057],
 [.48,.234,.147,-.071],[.533,.222,.131,-.082],[.563,.162,.115,-.09],
 [.585,.117,.102,-.1],[.605,.11,.10,-.107]
],.043)
part(coat,jacket,0,0,0,1,1,1)

oval(dark,0,.58,-.11,.251,.15,.216)

oval(0x523220,0,.079,-.006,.402,.082,.311)
oval(0x5e3b26,0,.542,-.097,.306,.114,.257)
for(let s of [-1,1]){
 oval(jacket,s*.194,.488,-.081,.16,.195,.197)
 
}
finish(torso)
function fabric(texture,isDenim=false){
 const mat=new T.MeshPhysicalMaterial({map:texture,bumpMap:texture,bumpScale:isDenim?.008:.014,roughness:isDenim?.86:.56,metalness:.03,sheen:isDenim?.45:0,sheenRoughness:.75,sheenColor:new T.Color(0x9cb8d8),envMapIntensity:.75,side:T.DoubleSide})
 mat.onBeforeCompile=shader=>{shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.rgb*=1.15+texture2D(map,vMapUv*vec2(1.35,.8)).rrr*2.8;')}
 return mat
}
const hide=fabric(maps.leather,false),jeans=fabric(maps.cloth,true)
torso.children.forEach(m=>{m.material=hide;m.castShadow=m.receiveShadow=true})

// Independently articulated helmet. The visor follows the turn before the shoulders.
const helmet=new T.Group()
helmet.position.set(0,.75,-.116)
torso.add(helmet)
oval(0x20252b,0,0,0,.349,.357,.377)
oval(0x141419,0,-.087,-.049,.336,.166,.364)
oval(0x283641,0,-.012,-.093,.359,.185,.3)
oval(0x11171a,0,-.119,-.134,.282,.09,.191)
for(let s of [-1,1]){
 cyl(0x1b1b1b,.175*s,-.021,-.025,.064,.015,.064,0,0,pi/2)
 cyl(0xd6b577,.182*s,-.021,-.025,.033,.012,.033,0,0,pi/2)
 for(let i=0;i<3;i++)box(0x090c0e,.037*s,-.101+.014*i,-.224,.048,.006,.012)
}
for(let [X,w] of [[0,.028],[-.027,.007],[.027,.007]]){
 const line=[]
 for(let i=0;i<=32;i++){
  let a=-1.22+3.68*i/32
  line.push(V(X,.178*cos(a),.189*sin(a)))
 }
 const stripe=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(line),36,w*.5,8,false),new T.MeshStandardMaterial({color:0xe4b45d,metalness:.75,roughness:.22}))
 stripe.castShadow=true;helmet.add(stripe)
}
finish(helmet)
const lacquer=new T.MeshPhysicalMaterial({roughness:.18,metalness:.16,clearcoat:1,clearcoatRoughness:.04,envMap:fallbackEnv,envMapIntensity:1.35})
helmet.children.forEach(m=>{if(m.isInstancedMesh){m.material=lacquer;m.castShadow=m.receiveShadow=true}})
// Raised collar, seams and yoke on the jacket.
const trimGroup=new T.Group()
torso.add(trimGroup)
oval(0x633b22,0,.555,-.09,.341,.094,.306)
for(let s of [-1,1]){
 rod(0x9a6d43,V(0,.446,.091),V(.163*s,.469,.035),.010)
 rod(0x6b4024,V(.159*s,.462,.037),V(.15*s,.186,.082),.010)
 oval(0x784a2d,.215*s,.517,-.084,.132,.113,.227)
}
rod(0x6b4024,V(0,.436,.094),V(0,.118,.143),.005)
finish(trimGroup)
trimGroup.children.forEach(m=>{if(m.isInstancedMesh)m.castShadow=true})

const limbs=[]
function limb(c,r){
 const type=limbs.length%6
 const profile=[
  [.64,.98,1.06,1.01,1.05,1.04,1.08,1.12,1.18,1.12,.61],
  [.69,.85,1,.94,.99,1.06,1.12,1.03,1.08,1.07,.71],
  [.54,.82,.88,1.03,1.05,1.01,.85,.3],
  [.62,.87,1.02,.97,1.06,1.09,1.12,1.15,1.19,1.08,.74],
  [.65,.88,.82,.96,1,1.08,1,1.09,1.13,1,.72],
  [.1,.91,1.04,.9,.73]
 ][type]
 const shape=tailoring(profile.map((k,i)=>[i/(profile.length-1)-.5,r*k,r*k*(type===0?1.12:.99)]),type%3===2?0:.086)
 const m=new T.Mesh(shape,new T.MeshStandardMaterial({color:c,roughness:type%3===2?.58:.5,metalness:.05}))
 if(c===jacket||c===denim){m.material=(c===jacket?hide:jeans).clone();m.material.color.set(c);m.material.onBeforeCompile=(c===jacket?hide:jeans).onBeforeCompile}
 m.castShadow=m.receiveShadow=true
 rider.add(m);limbs.push(m)
}
for(let s of [-1,1]){
 limb(denim,.091);limb(denim,.069);limb(0x241b19,.065)
 limb(jacket,.073);limb(jacket,.064);limb(dark,.05)
}
const clamp=t=>Math.min(1,Math.max(0,t))
function ease(t){t=clamp(t);return t*t*(3-2*t)}
function pose(t){
 const k=ease((t-.18)/.72),lift=sin(pi*k)
 torso.position.set(-.415*(1-k),.935+.093*lift-.078*ease((t-.76)/.24),.195)
 const ride=t===1&&intro>=duration
 const tuck=ride?clamp(abs(speed)/30):0
 const look=ride?Math.max(-.6,Math.min(.6,-steer*.69+lean*.61)):0
 torso.rotation.set(-.13*tuck-(ride?pitch*1.45:0),look*.24,ride?lean*.14:0)
 helmet.rotation.set(tuck*.09,look,ride?-lean*.42:0)
 if(ride)torso.position.y-=.016*tuck+.009*pressure*clamp(abs(speed)/3)
 let i=0
 function link(a,b){
  let m=limbs[i++],d=b.clone().sub(a)
  m.position.copy(a).lerp(b,.5);m.scale.y=d.length()+.045
  m.quaternion.setFromUnitVectors(V(0,1,0),d.normalize())
 }
 for(let s of [-1,1]){
  let hip=torso.position.clone().add(V(.097*s,0,0))
  let swing=s>0?lift:0
  let foot=V(-.411+.133*s,.078,.14).lerp(V(.212*s,.313,-.095),s>0?k:ease((t-.78)/.22))
  foot.z+=swing*.88;foot.y+=swing*.84
  if(s<0&&t>.86){
   const reach=planted*ease((t-.86)/.14)
   foot.y-=.23*reach;foot.x-=.082*reach;foot.z+=.16*reach
   if(ride)foot.y+=.042*sin(pi*clamp(shift/.15))
  }
  let knee=hip.clone().lerp(foot,.5)
  knee.z-=.055+.21*k-.25*swing;knee.x+=s*(.074*k+.21*swing);knee.y+=.13*k+.25*swing
  link(hip,knee);link(knee,foot);link(foot,foot.clone().add(V(0,0,-.171)))
  let shoulder=V(.19*s,.506,-.081).applyQuaternion(torso.quaternion).add(torso.position)
  let hand=shoulder.clone().add(V(.055*s,-.47,-.053)).lerp(V(.34*s,1.08,-.355),ease((t-(s>0?.34:0))/.46))
  if(t===1)hand.sub(fork.position).applyAxisAngle(V(0,1,0),-steer).add(fork.position)
  // Bend around a pole pointing outward and back, keeping hands on the grips.
  const arm=hand.clone().sub(shoulder),span=arm.length()
  arm.normalize()
  const pole=V(s*.7,-.66,.93)
  pole.addScaledVector(arm,-arm.dot(pole)).normalize()
  const elbow=shoulder.clone().lerp(hand,.5).addScaledVector(pole,Math.sqrt(Math.max(.001,.30**2-span**2*.25)))
  link(shoulder,elbow);link(elbow,hand);link(hand,hand.clone().add(V(0,-.033,-.062)))
 }
}
const blur=canvas2d(128)
const fade=blur.createRadialGradient(64,64,2,64,64,64)
fade.addColorStop(0,'#130f12ef');fade.addColorStop(.54,'#1f161ade');fade.addColorStop(1,'#19192100')
blur.fillStyle=fade;blur.fillRect(0,0,128,128)
const occlusion=new T.CanvasTexture(blur.canvas)
const shadowQuad=new T.PlaneGeometry(2,2)
function shadow(parent,w,d){
 let m=new T.Mesh(shadowQuad,new T.MeshBasicMaterial({map:occlusion,transparent:true,opacity:.45,depthWrite:false}))
 m.rotation.x=-pi/2;m.scale.set(w,d,1);m.position.set(0,.033,0);parent.add(m);return m
}
shadow(bike,.52,1.38)
for(let s of [-1,1])shadow(bike,.16,.36).position.z=.695*s
const silhouette=canvas2d(256)
const shadeMap=new T.CanvasTexture(silhouette.canvas)
shadeMap.generateMipmaps=false;shadeMap.minFilter=T.LinearFilter
const cast=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshBasicMaterial({map:shadeMap,transparent:true,opacity:0,depthWrite:false}))
cast.visible=false
cast.rotation.x=-pi/2;cast.position.y=.024;bike.add(cast)
const joints=Array.from({length:8},()=>new T.Vector3())
function paintShadow(){
 shadeMap.needsUpdate=false
}
const INTERACTABLES=[]
// Small details belong outside the rideable carriageway.
for(const s of [-1,1]){
 for(let X of [-153,-115,-79,-57]){
  let Z=X*.055+9.69*s
  for(let offset of [-.77,.77]){
   box(dark,X+offset,.29,Z,.075,.58,.48)
   box(dark,X+offset,.74,Z+s*.235,.075,.6,.055)
  }
  for(let j=0;j<4;j++){
   box(0x814224,X,.51,Z+s*(j*.125-.17),2.16,.07,.114)
   box(0x985130,X,.645+j*.113,Z+s*.25,2.16,.094,.055)
  }
  INTERACTABLES.push({type:'bench',x:X,z:Z,ry:s>0?pi:0,title:'Park Bench · विश्राम बेंच',hi:'पार्क बेंच',en:'Rest along Kartavya Path and watch Delhi pass by.'})
 }
}
function vendor(X,s,color,label,hiLabel,desc){
 const Z=X*.055+s*9.47
 box(color,X,.79,Z,1.89,.6,.88)
 box(white,X,1.1,Z,2,.075,1)
 for(let side of [-1,1]){
  for(let d of [-1,1]){
   cyl(dark,X+.64*side,.31,Z+d*.39,.605,.078,.605,pi/2)
   cyl(0x9e9b87,X+.64*side,.31,Z+d*.39,.495,.093,.495,pi/2)
   cyl(dark,X+.64*side,.31,Z+d*.39,.419,.099,.419,pi/2)
   cyl(0xbeab82,X+.85*side,1.71,Z+d*.36,.037,1.41,.037)
  }
 }
 for(let i=0;i<11;i++){
  let c=i%2?white:color
  box(c,X-1+.2*i,2.42,Z,.204,.1,1.45)
  box(c,X-1+.2*i,2.3,Z-s*.69,.203,.21,.04)
  for(let j=0;j<3;j++)orb([0xe99421,0xa8b537,0xc74916][Math.floor(i/4)],X-.75+i*.146,1.21+rand()*.063,Z+j*.14-.2,.16,.16,.16)
 }
 const c=canvas2d(512)
 c.fillStyle='#72371e';c.fillRect(0,0,512,512)
 c.font='bold 94px Arial';c.textAlign='center';c.fillStyle='#fff1c1'
 c.fillText(label,256,232,465);c.font='bold 87px Arial';c.fillText('NEW DELHI',256,355,410)
 let m=new T.Mesh(new T.PlaneGeometry(1.64,.49),new T.MeshStandardMaterial({map:new T.CanvasTexture(c.canvas),roughness:.74,metalness:.04}))
 m.position.set(X,.79,Z-.452*s);m.rotation.y=s>0?pi:0;m.receiveShadow=true;world.add(m)
 INTERACTABLES.push({type:'stall',x:X,z:Z,title:label+' · '+hiLabel,hi:'नमस्ते! गरमा-गरम लीजिए (Enjoy fresh Delhi street fare!)',en:desc})
}
vendor(-144,1,0x8f4c1e,'GARAM CHAI','गरम चाय','Steaming masala chai brewed with ginger & cardamom on Kartavya Path.')
vendor(-128,-1,0xb22219,'FRUIT CHAAT','फ्रूट चाट','Fresh spiced fruit chaat tossed with rock salt and lemon.')
vendor(-93,1,0x1d7869,'FRESH JUICE','ताज़ा जूस','Chilled mosambi & sugarcane juice pressed to order.')
vendor(-52,-1,0xaf3c21,'STREET CHAAT','दिल्ली चाट','Crispy aloo tikki and golgappe served by evening stalls.')
INTERACTABLES.push({type:'metro',x:-474,z:-39.5,title:'Central Secretariat Metro · केंद्रीय सचिवालय',hi:'मेट्रो स्टेशन — येलो और वायलेट लाइन इंटरचेंज',en:'Interchange hub linking Kartavya Path, Connaught Place, and Old Delhi.'})
finish()
const walkers=[]
const pedestrianShape=new T.SphereGeometry(.5,12,8)
const personPart=(...args)=>part(pedestrianShape,...args)
const walkerTops=[0x2c3e55,0xeab95c,0x973233,0xf1e9dd,0x2e6f6e,0x5a3e6b,0x3d5c3a]
const walkerPants=[0x242a32,0x3a4858,0x4a3d33,0x1e2228]
for(let i=0;i<24;i++){
 const person=new T.Group(),legs=[],arms=[]
 const arch=i%5 // 0:office, 1:student, 2:tourist, 3:vendor/shopkeeper, 4:local
 const top=walkerTops[i%walkerTops.length],pants=walkerPants[i%walkerPants.length]
 const skin=[0x995c3b,0x854e32,0xa86b49][i%3]
 personPart(top,0,1.12,0,.46,.71,.285);personPart(top,0,1.32,0,.503,.26,.296)
 if(arch===1)box(0x284b70,0,1.18,.21,.3,.36,.15) // student backpack
 personPart(skin,0,1.566,0,.244,.315,.243)
 personPart(arch===2?0xd6c39a:0x231e1a,0,1.663,.021,arch===2?.34:.256,arch===2?.14:.18,arch===2?.34:.251)
 finish(person)
 for(let side of [-1,1]){
  let arm=new T.Group();arm.position.set(side*.227,1.36,0);arms.push(arm);person.add(arm)
  personPart(top,0,-.12,0,.145,.33,.16);cyl(skin,0,-.36,0,.105,.392,.106);finish(arm)
  let leg=new T.Group();leg.position.set(side*.1,.88,0);legs.push(leg);person.add(leg)
  cyl(pants,0,-.41,0,.174,.85,.18)
  personPart(dark,0,-.826,-.046,.174,.127,.3);finish(leg)
 }
 person.scale.setScalar(.88+rand()*.21)
 shadow(person,.35,.53)
 scene.add(person)
 const chat=i>=18
 const cx=chat?-142+(i-18)*15:(-162+i*6.5)
 const cs=i%2?1:-1
 walkers.push({person,legs,arms,X:cx,s:cs,v:chat?0:(.76+rand()*.65)*(i%3?-1:1),phase:rand()*pi*2,chat,arch,react:0})
}

let pedMult=1,trafficMult=1,walkTick=0
function walk(dt){
 walkTick++
 const cx=camera.position.x,cz=camera.position.z
 for(let i=0;i<walkers.length;i++){
  const p=walkers[i]
  const dist=hypot(p.X-cx,(p.X*.055+p.s*8.8)-cz)
  if(dist>280)continue
  const far=dist>95
  if(far&&(walkTick%3)!==(i%3))continue
  const stepDt=far?dt*3:dt
  if(p.react>0)p.react=Math.max(0,p.react-stepDt)
  if(!p.chat){
   p.X+=p.v*stepDt*(p.react>0?1.65:1)
   if(p.X>-44||p.X< -166)p.v*=-1
   p.phase+=abs(p.v)*stepDt*4.8
  }else{
   p.phase+=stepDt*1.8
  }
  const stride=p.chat?0:sin(p.phase)
  p.person.position.set(p.X,abs(stride)*.026,p.X*.055+p.s*(p.chat?9.2:8.79))
  p.person.rotation.y=p.chat?(i%2?0:pi):(p.v>0?-pi/2:pi/2)
  p.legs[0].rotation.x=.39*stride
  p.legs[1].rotation.x=-p.legs[0].rotation.x
  p.arms[0].rotation.x=p.react>0?-1.2:-.28*stride
  p.arms[1].rotation.x=p.chat?.25*sin(p.phase):.28*stride
 }
}

const carGlass=new T.MeshPhysicalMaterial({color:0x1b2b34,roughness:.06,metalness:.85,clearcoat:1,envMap:fallbackEnv,envMapIntensity:1.4})
const carPaint=new T.MeshPhysicalMaterial({roughness:.24,metalness:.32,clearcoat:.9,clearcoatRoughness:.08,envMap:fallbackEnv,envMapIntensity:1.25})
const carTail=new T.MeshStandardMaterial({color:0xd82a1a,emissive:0xd91808,emissiveIntensity:1.1,roughness:.2})
const carHead=new T.MeshStandardMaterial({color:0xfff7dc,emissive:0xffdf9a,emissiveIntensity:1.4,roughness:.15})
const traffic=[]
function vehicle(axis,lane,pos,dir,kind,color){
 let car=new T.Group()
 const auto=kind==='auto',bus=kind==='bus',scooter=kind==='scooter',van=kind==='van'
 if(bus){
  box(color,0,1.45,0,2.45,2.4,8.6)
  box(glass,0,1.78,0,2.49,.95,7.8)
  box(dark,0,2.7,0,2.2,.18,7.9)
  for(let s of [-1,1]){
   tyre(s*1.12,.45,2.6,.9);tyre(s*1.12,.45,-2.5,.9)
   box(red,.82*s,.75,4.32,.36,.24,.08);box(white,.82*s,.75,-4.32,.4,.24,.08)
  }
 }else if(scooter){
  box(color,0,.62,0,.46,.52,1.65);box(dark,0,.86,.18,.34,.18,.68)
  box(color,0,1.02,-.56,.52,.32,.22);box(0x283645,0,1.34,.08,.36,.68,.26);box(dark,0,1.82,.02,.32,.32,.32)
  tyre(0,.26,.58,.52);tyre(0,.26,-.58,.52)
  box(red,0,.78,.85,.18,.12,.06);box(white,0,.92,-.7,.18,.16,.06)
 }else if(van){
  box(color,0,1.02,0,2.05,1.45,4.85)
  box(glass,0,1.45,-1.65,1.86,.58,1.25)
  box(dark,0,.4,2.44,2.06,.18,.1);box(dark,0,.4,-2.44,2.06,.18,.1)
 }else if(auto){
  box(0x16854c,0,.68,0,1.6,.96,2.62)
  box(gold,0,1.55,.07,1.66,.99,2.53)
  box(glass,0,1.52,.04,1.71,.68,2.59)
  box(gold,0,2,.04,1.79,.24,2.71)
  box(dark,0,1.53,1.35,1.68,.87,.04)
  box(glass,0,1.59,1.39,1,.43,.04)
  tyre(0,.32,-1.25,.62)
 }else{
  box(color,0,.62,0,1.94,.66,4.28)
  box(dark,0,.38,2.15,1.96,.18,.12)
  box(dark,0,.38,-2.15,1.96,.18,.12)
  box(glass,0,1.24,.18,1.76,.58,2.35)
  box(color,0,1.56,.22,1.72,.11,1.95)
  box(glass,0,1.22,-1.04,1.74,.52,.36,-.48)
  box(glass,0,1.24,1.38,1.74,.50,.32,.42)
  box(dark,0,.64,-2.15,.9,.28,.06)
 }
 if(!bus&&!scooter)for(let s of [-1,1]){
  tyre(s*(auto?.78:.95),.33,auto?.85:(van?1.5:1.32),.66)
  if(!auto)tyre(s*.95,.33,van?-1.5:-1.32,.66)
  box(red,.63*s,.83,auto?1.33:(van?2.44:2.12),.32,.22,.07)
  box(white,.63*s,.83,auto?-1.32:(van?-2.44:-2.12),.36,.22,.07)
  box(auto?gold:color,s*(auto?.84:.92),1.5,0,.09,.81,.13)
 }
 if(!bus&&!scooter)box(gold,0,.54,auto?1.34:(van?2.44:2.12),.49,.16,.08)
 for(const [g,items] of batch){
  const byMat=new Map()
  for(const item of items){
   const hex=item[1].getHex()
   const mat=hex===glass?carGlass:hex===red?carTail:hex===white?carHead:(hex===0x10141a||hex===dark)?matte:carPaint
   if(!byMat.has(mat))byMat.set(mat,[])
   byMat.get(mat).push(item)
  }
  for(const [mat,parts] of byMat){
   const mesh=new T.InstancedMesh(g,mat,parts.length)
   parts.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,mat===carGlass||mat===carTail||mat===carHead?new T.Color(0xffffff):c)})
   mesh.receiveShadow=true;car.add(mesh)
  }
 }
 batch.clear();shadow(car,scooter?.48:bus?1.85:1.35,scooter?1.1:bus?4.7:auto?1.7:2.52)
 scene.add(car);car.rotation.y=(axis?-pi/2:0)+(dir>0?pi:0)
 traffic.push({car,axis,lane,pos,dir,auto,bus,scooter,van,kind,speed:bus?8.2:scooter?11.5:10,parked:false,braking:false})
}
for(let i=0;i<36;i++){
 const kind=i%12===0?'bus':i%7===0?'scooter':i%9===0?'van':i%3===0?'auto':'car'
 const col=kind==='bus'?(i%2?0x1f8c4d:0xc73624):kind==='van'?0xf2ede0:[white,0x355576,red,0x969da1,0x274e5e][i%5]
 vehicle(false,0,i*circuit/36,1,kind,col)
}
// Parked cars in C-Hexagon / outer service bays (away from pedestrian footpaths).
for(const [px,pz,pr,pc] of [[156,56,.42,0x969da1],[-174,48,1.45,0x355576],[-172,-44,1.65,white]]){
 vehicle(false,0,0,1,'car',pc)
 const p=traffic[traffic.length-1];p.parked=true;p.car.position.set(px,0,pz);p.car.rotation.y=pr
}
// Keep the individual pose hierarchies for game logic, but combine their visible
// geometry by material and shape. This also batches the contact shadows.
let activeCars=0,activeWalkers=0
function groupActors(actors){
 const buckets=new Map(),identity=new T.Matrix4(),neutral=new T.Color()
 for(const root of actors){
  root.traverse(m=>{
   if(!m.isMesh)return
   const key=m.geometry===shadowQuad?'shadows':m.geometry.uuid+':'+m.material.uuid
   if(!buckets.has(key))buckets.set(key,{geometry:m.geometry,material:m.material,isShadow:m.geometry===shadowQuad,items:[]})
   const b=buckets.get(key)
   for(let i=0;i<(m.count||1);i++){
    const matrix=identity.clone(),color=neutral.clone()
    if(m.isInstancedMesh){m.getMatrixAt(i,matrix);m.getColorAt(i,color)}
    b.items.push({m,matrix,color})
   }
   m.visible=false
  })
 }
 for(let b of buckets.values()){
  b.mesh=new T.InstancedMesh(b.geometry,b.material,b.items.length)
  b.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  b.mesh.frustumCulled=false
  b.mesh.castShadow=!b.isShadow
  b.mesh.receiveShadow=b.material===matte||b.material===carPaint
  scene.add(b.mesh)
 }
 const transform=new T.Matrix4()
 return ()=>{
  let vc=0,wc=0
  const maxD=Math.min(drawDist,560)
  const carCap=Math.round(trafficMax*trafficMult)
  const pedCap=Math.round(walkers.length*pedMult)
  for(let i=0;i<actors.length;i++){
   const root=actors[i],isCar=i>=walkers.length,carIdx=i-walkers.length
   const withinCap=isCar?(carIdx<carCap||traffic[carIdx]?.parked):(i<pedCap)
   const d=hypot(root.position.x-camera.position.x,root.position.z-camera.position.z)
   root.visible=withinCap&&camera.position.y<950&&d<maxD
   if(root.visible){root.updateMatrixWorld();if(isCar)vc++;else wc++}
  }
  activeCars=vc;activeWalkers=wc
  for(let b of buckets.values()){
   let n=0
   for(let {m,matrix,color} of b.items){
    let root=m.parent
    while(root.parent!==scene)root=root.parent
    if(!root.visible)continue
    b.mesh.setMatrixAt(n,transform.multiplyMatrices(m.matrixWorld,matrix))
    b.mesh.setColorAt(n++,color)
   }
   b.mesh.count=n
   b.mesh.visible=n>0
   b.mesh.instanceMatrix.needsUpdate=true
   if(n)b.mesh.instanceColor.needsUpdate=true
  }
 }
}
const updateActors=groupActors([...walkers.map(p=>p.person),...traffic.map(v=>v.car)])

// Local rain streaks & rear-wheel water spray (pooled LineSegments/Points with zero per-frame allocations).
const RAIN_N=520
const rainGeo=new T.BufferGeometry();rainGeo.setAttribute('position',new T.Float32BufferAttribute(new Array(RAIN_N*6).fill(0),3))
const rainPos=rainGeo.attributes.position.array
function seedDrop(i,y0){
 const rx=(Math.random()-.5)*46,ry=y0!==undefined?y0:Math.random()*24,rz=(Math.random()-.5)*46
 rainPos[i*6]=rx;rainPos[i*6+1]=ry;rainPos[i*6+2]=rz
 rainPos[i*6+3]=rx-.06;rainPos[i*6+4]=ry+.72;rainPos[i*6+5]=rz-.03
}
for(let i=0;i<RAIN_N;i++)seedDrop(i)
const rainMat=new T.LineBasicMaterial({color:0xc9d9e8,transparent:true,opacity:0,depthWrite:false})
const rainPoints=new T.LineSegments(rainGeo,rainMat);rainPoints.frustumCulled=false;scene.add(rainPoints)
const SPRAY_N=48,sprayVel=Array.from({length:SPRAY_N},()=>({vx:0,vy:0,vz:0,life:0}))
const sprayGeo=new T.BufferGeometry();sprayGeo.setAttribute('position',new T.Float32BufferAttribute(new Array(SPRAY_N*3).fill(-10),3))
const sprayPos=sprayGeo.attributes.position.array
const sprayMat=new T.PointsMaterial({color:0xdde6ee,size:.16,transparent:true,opacity:0,depthWrite:false})
const sprayPoints=new T.Points(sprayGeo,sprayMat);sprayPoints.frustumCulled=false;scene.add(sprayPoints)
let sprayCursor=0,rainAmt=0,sigClock=0
function updateWeatherParticles(dt){
 rainMat.opacity=rainAmt*.38
 rainPoints.visible=rainAmt>.02&&camera.position.y<55
 if(rainPoints.visible){
  rainPoints.position.set(camera.position.x,0,camera.position.z)
  const p=rainGeo.attributes.position.array
  for(let i=0;i<RAIN_N;i++){
   p[i*6+1]-=dt*24;p[i*6]+=dt*1.9
   p[i*6+4]-=dt*24;p[i*6+3]+=dt*1.9
   if(p[i*6+1]<0)seedDrop(i,18+Math.random()*6)
  }
  rainGeo.attributes.position.needsUpdate=true
 }
 const spraying=wetness>.22&&abs(speed)>5&&intro>=duration
 sprayMat.opacity=spraying?Math.min(.48,wetness*abs(speed)/35):0
 sprayPoints.visible=sprayMat.opacity>.02
 if(sprayPoints.visible){
  if(dt>0){
   const sv=sprayVel[sprayCursor];sprayCursor=(sprayCursor+1)%SPRAY_N
   const bx=x-sin(yaw)*.78,bz=z+cos(yaw)*.78
   sprayPos[sprayCursor*3]=bx+(Math.random()-.5)*.16
   sprayPos[sprayCursor*3+1]=.18+Math.random()*.1
   sprayPos[sprayCursor*3+2]=bz+(Math.random()-.5)*.16
   sv.vx=-sin(yaw)*speed*.3+(Math.random()-.5)*.9;sv.vy=1.1+Math.random()*1.4;sv.vz=cos(yaw)*speed*.3+(Math.random()-.5)*.9;sv.life=.42
  }
  for(let i=0;i<SPRAY_N;i++){
   const sv=sprayVel[i]
   if(sv.life>0){sv.life-=dt;sv.vy-=6.5*dt;sprayPos[i*3]+=sv.vx*dt;sprayPos[i*3+1]=Math.max(.03,sprayPos[i*3+1]+sv.vy*dt);sprayPos[i*3+2]+=sv.vz*dt}
   else sprayPos[i*3+1]=-10
  }
  sprayGeo.attributes.position.needsUpdate=true
 }
}
const TOD={
 morning:{dir:[-.65,.32,.68],sun:0xffe6c4,sunI:2.65,sky:0x9fc9ff,gnd:0x8b755c,hemiI:1.1,zen:0x2b6ec4,hor:0xf4cea3,fog:0xeedbc2,fogD:.0044,night:0},
 afternoon:{dir:[-.28,.86,-.42],sun:0xfff5e0,sunI:3.35,sky:0x9ad0ff,gnd:0x8a7d66,hemiI:1.25,zen:0x1b68cf,hor:0xcde0ef,fog:0xdbe5ec,fogD:.0034,night:0},
 golden:{dir:[-.427,.388,-.816],sun:0xffd6a1,sunI:3.15,sky:0xaacbff,gnd:0x91755a,hemiI:1.15,zen:0x1f62b5,hor:0xf4b678,fog:0xead0b3,fogD:.0042,night:0},
 sunset:{dir:[-.52,.13,-.84],sun:0xff9452,sunI:2.35,sky:0x6d7ab5,gnd:0x66493d,hemiI:.92,zen:0x19295e,hor:0xf07f4c,fog:0xd18a66,fogD:.0048,night:.38},
 night:{dir:[-.35,.55,-.75],sun:0x88aee6,sunI:.65,sky:0x36528a,gnd:0x2a2730,hemiI:.82,zen:0x050918,hor:0x172440,fog:0x121b2e,fogD:.0044,night:1}
}
const tmpColA=new T.Color(),tmpColB=new T.Color(),tmpVec=new T.Vector3()
function updateEnvironment(dt){
 const rate=dt?Math.min(1,dt*2.4):1
 const t=TOD[todMode]||TOD.golden
 const isRain=weatherMode==='rain',isCloudy=weatherMode==='cloudy'||isRain,isHaze=weatherMode==='haze'
 const targetRain=isRain?1:0,targetCloud=isRain?.92:isCloudy?.78:0,targetWet=isRain?.94:0
 rainAmt+=(targetRain-rainAmt)*rate
 wetness+=(targetWet-wetness)*rate
 uCloud.value+=(targetCloud-uCloud.value)*rate
 uNight.value+=(t.night-uNight.value)*rate
 uRainTime.value+=dt
 tmpVec.set(...t.dir).normalize()
 uSunDir.value.lerp(tmpVec,rate).normalize()
 tmpColA.setHex(t.sun);if(isCloudy)tmpColA.lerp(tmpColB.setHex(0xc8d2de),.55)
 sun.color.lerp(tmpColA,rate)
 sun.intensity+=((t.sunI*(isCloudy?.42:isHaze?.72:1))-sun.intensity)*rate
 hemi.color.lerp(tmpColA.setHex(t.sky),rate)
 hemi.groundColor.lerp(tmpColB.setHex(t.gnd),rate)
 hemi.intensity+=((t.hemiI*(isCloudy?.88:1))-hemi.intensity)*rate
 bounce.intensity+=((.95*(1-.65*t.night)*(isCloudy?.6:1))-bounce.intensity)*rate
 uZenith.value.lerp(tmpColA.setHex(t.zen),rate)
 uHorizon.value.lerp(tmpColB.setHex(isCloudy?0x98a4b0:isHaze?0xe8c79e:t.hor),rate)
 const fogTarget=isCloudy?0x9ea8b2:isHaze?0xe2c29d:t.fog
 scene.fog.color.lerp(tmpColA.setHex(fogTarget),rate)
 const baseFogD=isRain?.0054:isHaze?.0072:isCloudy?.0045:t.fogD
 const alt=Math.max(0,camera.position.y)
 scene.fog.density=baseFogD/(1+alt*.047)
 const glow=uNight.value
 lampGlowMat.emissiveIntensity=.22+glow*2.4
 gateGlow.intensity=glow*26
 canopyGlow.intensity=glow*18
 headBeam.intensity=1.6+glow*11.5+rainAmt*2.2
 headBeam.distance=24+glow*16
 headLens.material.emissiveIntensity=1.6+glow*1.8
}
updateEnvironment(0)

const ringSignals=[]
for(const r of route){
 if(abs(r.b)<28&&abs(r.a)<220&&(ringSignals.length===0||abs(r.start-ringSignals[ringSignals.length-1])>80))ringSignals.push(r.start)
}
function moveCars(dt){
 breeze(dt)
 walk(dt)
 sigClock+=dt
 const phase=Math.floor(sigClock/10)%3
 sigRed.emissiveIntensity=phase===0?1.8:.12
 sigGreen.emissiveIntensity=phase===1?1.8:.12
 const redLight=phase===0
 const aMax=2.2,bComf=3.2,s0=2.8,headway=1.35,sqrtAB=2*Math.sqrt(aMax*bComf)
 for(let i=0;i<traffic.length;i++){
  const v=traffic[i]
  if(v.parked||(dt>0&&i>=trafficMax*trafficMult))continue
  const lane=v.auto?-3:3
  const v0=v.scooter?11.8:v.bus?8.2:10.4
  if(v.speed===undefined)v.speed=v0
  let sMin=999,leadV=v0
  for(let j=0;j<traffic.length;j++){
   if(i===j||traffic[j].parked||j>=trafficMax*trafficMult)continue
   const o=traffic[j]
   if((o.auto?-3:3)!==lane)continue
   const gap=(o.pos-v.pos+circuit)%circuit-(o.bus?5.2:3.2)
   if(gap>0&&gap<sMin){sMin=gap;leadV=o.speed??v0}
  }
  if(redLight){
   for(let sp of ringSignals){
    const sg=(sp-v.pos+circuit)%circuit
    if(sg>1&&sg<28&&sg<sMin){sMin=sg;leadV=0}
   }
  }
  if(dt>0&&grace<=0&&started&&!onFoot){
   const dx=x-v.car.position.x,dz=z-v.car.position.z
   if(dx*dx+dz*dz<225){
    const fx=-sin(v.car.rotation.y),fz=-cos(v.car.rotation.y)
    const fwd=dx*fx+dz*fz,side=abs(dx*fz-dz*fx)
    if(fwd>1.5&&fwd<sMin&&side<2.6){sMin=fwd-1.4;leadV=Math.max(0,speed)}
   }
  }
  // Intelligent Driver Model (IDM) longitudinal car-following dynamics.
  const dv=v.speed-leadV
  const sStar=s0+Math.max(0,v.speed*headway+(v.speed*dv)/sqrtAB)
  const idmAccel=dt>0?aMax*(1-Math.pow(v.speed/v0,4)-(sStar/Math.max(.35,sMin))**2):0
  v.speed=Math.max(0,Math.min(v0,v.speed+idmAccel*dt))
  v.braking=idmAccel<-1.1
  v.pos=(v.pos+dt*v.speed)%circuit
  const [a,b,heading]=along(v.pos,lane)
  v.car.position.set(a,0,b);v.car.rotation.y=heading
 }
 updateWeatherParticles(dt)
}
moveCars(0)
let intro=0
const duration=13
function skip(){
 resetRig()
 intro=duration;pose(1);document.body.classList.remove('opening');keys.clear()
}
$('skip').onclick=skip
$('replay').onclick=()=>{
 resume();reset();lastSafe={x,z,yaw};intro=0;started=false
 document.body.classList.add('opening')
}
function fly(){
 const t=intro
 let h=30000*Math.exp(-8.67*Math.pow(clamp(t/8),1.42))
 let alpha=.7*(1-clamp(t/8))-.4
 let destination=V(x,1,z)
 let anchor=V(0,0,0).lerp(destination,ease((t-4.8)/3.2))
 let pos=V(-h*.4,h,h*alpha).add(anchor)
 let orbit=ease((t-7.2)/4.55)*2.24
 let close=V(x+3.25*cos(orbit),1.38+.24*cos(orbit),z-3.25*sin(orbit))
 pos.lerp(close,ease((t-6.4)/1.85))
 let end=ease((t-10.8)/2.2)
 pos.lerp(V(x-5.18*sin(yaw),2.46,z+5.18*cos(yaw)),end)
 camera.position.copy(pos)
 anchor.lerp(V(x+4*sin(yaw),1.08,z-4*cos(yaw)),end)
 camera.lookAt(anchor)
 pose(clamp((t-8.2)/3.3))
 $('chapter').textContent=t<4?'DELHI':t<8?'INDIA GATE':'BULLET 350'
 $('caption').textContent=t<4?'INDIA   /   28.613° N   77.229° E':t<8?'KARTAVYA PATH   /   NEW DELHI':'HERITAGE GREEN   /   350 CC'
 $('cinema').style.opacity=Math.min(ease(t/.7),1-ease((t-11)/1))
}
function projection(){
 updateChunks()
 updateActors()
 if(camera.position.y<30)paintShadow()
 const altitude=Math.max(0,camera.position.y)
 camera.near=Math.max(.06,altitude*.009)
 camera.far=Math.max(2200,altitude*4)
 sky.scale.setScalar(camera.far/520)
 sky.position.copy(camera.position)
 camera.updateProjectionMatrix()
 drawReflection()
}
// Single-track model. Speeds are m/s, wheelbase and distances are metres.
const wheelbase=1.39,gears=[0,6.8,11.9,17.4,23.6,33]
const damp=(from,to,rate,dt)=>from+(to-from)*(1-Math.exp(-rate*dt))
let steer=0,throttle=0,pressure=0,planted=1,pitch=0,gear=0,rpm=950,suspOffset=0,vibTime=0
let chase=0,camMode=0,travel=0,shift=0,leanVelocity=0,reverseDelay=0
let x,z,yaw,prevX,prevZ,prevYaw,speed,lean,crash=0,grace=0,target=0,toast=0,paused=false,started=false,photoMode=false
let onFoot=false,walkX=0,walkZ=0,walkYaw=0,walkPhase=0,sittingBench=null,navPath=[],nearbyInteract=null,activeCard=null,dlgLang='en'
const keys=new Set(),visited=new Set(),postcards=new Set()
const breadcrumbs=[]
let releaseGas=false,warning=''
const rig={angle:0,lift:0,goal:0,tilt:0,pointer:null,linger:0,arm:Infinity,mode:null,photoZoom:1}
const motionPrefs=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches
let steady=!!motionPrefs
// Standalone animated hero mesh used during Walking & Exploration Mode while bike stays parked.
const walkerHero=new T.Group(),wLegs=[],wArms=[]
{
 const whSkin=0xb6754d,whHelm=0x283641
 part(pedestrianShape,0x593620,0,1.12,0,.46,.71,.285);part(pedestrianShape,0x593620,0,1.32,0,.503,.26,.296)
 part(pedestrianShape,denim,0,.86,0,.41,.22,.26)
 part(pedestrianShape,whSkin,0,1.56,0,.24,.3,.24);part(pedestrianShape,whHelm,0,1.65,0,.33,.34,.35)
 finish(walkerHero)
 for(const s of [-1,1]){
  const a=new T.Group();a.position.set(s*.23,1.36,0);wArms.push(a);walkerHero.add(a)
  part(pedestrianShape,0x593620,0,-.12,0,.145,.33,.16);cyl(whSkin,0,-.36,0,.105,.39,.105);finish(a)
  const l=new T.Group();l.position.set(s*.1,.88,0);wLegs.push(l);walkerHero.add(l)
  cyl(denim,0,-.41,0,.174,.85,.18);part(pedestrianShape,0x241b19,0,-.826,-.046,.174,.127,.3);finish(l)
 }
 walkerHero.traverse(m=>{if(m.isMesh||m.isInstancedMesh){m.castShadow=m.receiveShadow=true}})
 shadow(walkerHero,.36,.52)
 walkerHero.visible=false
 scene.add(walkerHero)
}
function resetRig(){
 Object.assign(rig,{pointer:null,angle:0,goal:0,tilt:0,lift:0,linger:0,arm:Infinity,mode:null,photoZoom:1})
}
function installLook(canvas){
 canvas.onpointerdown=e=>{
  if((paused&&!photoMode)||intro<duration||rig.pointer!==null||e.button!==0)return
  rig.pointer=e.pointerId
  rig.startX=e.clientX;rig.startY=e.clientY
  rig.from=rig.angle;rig.base=rig.lift
  canvas.setPointerCapture(e.pointerId)
 }
 canvas.onpointermove=e=>{
  if(e.pointerId!==rig.pointer)return
  rig.goal=rig.from-(e.clientX-rig.startX)*2*pi/Math.max(innerWidth,540)
  rig.tilt=Math.max(-.16,Math.min(.58,rig.base+(e.clientY-rig.startY)*1.65/innerHeight))
 }
 canvas.onlostpointercapture=e=>{
  if(rig.pointer!==e.pointerId)return
  rig.pointer=null
  rig.linger=.9
 }
 canvas.onwheel=e=>{
  if(!photoMode)return
  e.preventDefault()
  rig.photoZoom=Math.max(.35,Math.min(2.4,rig.photoZoom+e.deltaY*.0012))
 }
}
if(renderer.domElement)installLook(renderer.domElement)
function cameraLimit(angle,len,rx=x,rz=z){
 const sx=sin(angle),cz=cos(angle)
 // Expand the piers a little so the camera's near plane clears the stone.
 for(let d=.45;d<len;d+=.15){
  const X=rx-sx*d,Z=rz+cz*d
  const side=abs(Z*cos(pathAngle)-X*sin(pathAngle))
  if(abs(X*cos(pathAngle)+Z*sin(pathAngle))<8.95&&side>5.28&&side<14.4||
    hypot(X-161,Z-9)<7.4)return Math.max(.5,d-.35)
 }
 return len
}
function follow(dt,rx=x,rz=z,ry=yaw){
 if(onFoot){rx=walkX;rz=walkZ;ry=walkYaw}
 rig.linger-=dt
 const v=onFoot?(sittingBench?0:2.2):abs(speed)
 if(!photoMode&&rig.pointer===null&&rig.linger<=0&&v>.35){
  const turns=Math.round(rig.angle/(2*pi))*2*pi
  rig.goal=turns;rig.tilt=0
 }
 const smoothing=steady?1:1-Math.exp(-dt*(rig.pointer===null?5:21))
 rig.angle+=(rig.goal-rig.angle)*smoothing
 rig.lift+=(rig.tilt-rig.lift)*smoothing
 if(camMode===3&&!photoMode){
  const tilt=steady?0:lean*.38,lookOff=keys.has('q')?pi:rig.angle
  const hx=rx-sin(ry)*.05,hz=rz+cos(ry)*.05
  camera.position.set(hx,onFoot?1.68:1.62+suspOffset*.6,hz)
  camera.rotation.order='YXZ'
  camera.rotation.set(-.07-(onFoot?0:pitch*.9)+rig.lift*.5,-ry-lookOff,onFoot?0:tilt)
  camera.fov=(camera.aspect<1?78:66)+(steady||onFoot?0:v*.22)
  rig.arm=.2
  return
 }
 const close=camMode===1,wide=camMode===2
 const desired=onFoot
  ?[3.6*(photoMode?rig.photoZoom:1),1.88,.11,camera.aspect<1?76:58]
  :[((close?3.15:wide?7.5:5.18)+v*.035)*(photoMode?rig.photoZoom:1),close?1.73:wide?3.72:2.46,
   close?.082:wide?.227:.149,(camera.aspect<1?76:close?62:57)+(steady||photoMode?0:v*.26)]
 if(!rig.mode||!dt||steady||photoMode)rig.mode=desired
 else rig.mode=desired.map((goal,i)=>damp(rig.mode[i],goal,8,dt))
 const offset=keys.has('q')?pi:rig.angle
 const facing=(onFoot?walkYaw:chase)+offset
 const [distance,height,down,fov]=rig.mode
 const desiredArm=distance*cos(rig.lift)
 const limit=cameraLimit(facing,desiredArm,rx,rz)
 rig.arm=!Number.isFinite(rig.arm)||!dt||steady||photoMode?limit:Math.min(limit,damp(rig.arm,limit,9,dt))
 const pull=clamp(1-rig.arm/desiredArm)
 const bob=steady||photoMode||onFoot?0:.009*sin(travel*2.4)*clamp(v/8)-pitch*1.2
 const y=Math.max(1.05,height+bob+distance*sin(rig.lift)+pull*.7)
 camera.position.set(rx-sin(facing)*rig.arm,y,rz+cos(facing)*rig.arm)
 const focus=height-distance*Math.tan(down)
 const aim=Math.atan2(y-focus,rig.arm)
 const peek=steady||photoMode||onFoot?0:(ry-chase)*.47*cos(offset)
 camera.rotation.order='YXZ'
 camera.rotation.set(-aim,-facing-peek,steady||onFoot?0:lean*.085)
 camera.fov=fov
}

function park(){
 resetRig()
 breadcrumbs.length=0
 warning=''
 releaseGas=false
 speed=lean=steer=throttle=pressure=pitch=gear=shift=leanVelocity=reverseDelay=suspOffset=0
 planted=1;chase=yaw;rpm=950;grace=2
 prevX=x;prevZ=z;prevYaw=yaw
}
function reset(){
 onFoot=false;sittingBench=null
 torso.visible=true;limbs.forEach(m=>m.visible=true)
 walkerHero.visible=false
 x=-140;z=-7.7;yaw=pi/2+pathAngle;crash=0;park()
}
reset()
function notify(msg){$('notice').textContent=msg;toast=2.5}
function collision(X,Z){
 for(let i=0;i<traffic.length;i++){
  const v=traffic[i]
  if(!v.parked&&i>=trafficMax*trafficMult)continue
  let dx=X-v.car.position.x,dz=Z-v.car.position.z
  if(dx*dx+dz*dz>(v.bus?36:14))continue
  let a=v.car.rotation.y,c=cos(a),s=sin(a)
  for(let k of [-.68,0,.68]){
   let u=dx+sin(yaw)*k,w=dz-cos(yaw)*k
   if(abs(c*u-s*w)<(v.bus?1.45:v.auto?1.09:1.27)&&abs(s*u+c*w)<(v.bus?4.45:v.auto?1.66:2.39))return true
  }
 }
 return false
}
function checkDiscovery(px,pz){
 let dirty=false
 for(let i=0;i<stops.length;i++){
  const [name,X,Z]=stops[i]
  if(hypot(px-X,pz-Z)<(i===1?66:25)&&(!visited.has(i)||target===i)){
   visited.add(i);postcards.add(i);dirty=true
   notify(visited.size===5?'All 5 main landmarks found · Keep exploring!':name+' discovered!')
   if(target===i)target=stops.findIndex((_,j)=>!visited.has(j))
  }
 }
 for(let i=0;i<LANDMARKS.length;i++){
  const L=LANDMARKS[i]
  if(!postcards.has(i)&&hypot(px-L.x,pz-L.z)<34){
   postcards.add(i);dirty=true
   notify('Postcard collected: '+L.name)
  }
 }
 if(dirty)persistProgress()
}
function updateInteractables(){
 const px=onFoot?walkX:x,pz=onFoot?walkZ:z
 let best=null,bd=5.2
 for(const item of INTERACTABLES){
  const d=hypot(px-item.x,pz-item.z)
  if(d<bd){bd=d;best=item}
 }
 if(!best){
  for(let i=0;i<LANDMARKS.length;i++){
   const L=LANDMARKS[i],d=hypot(px-L.x,pz-L.z)
   if(d<28){best={type:'landmark',idx:i,x:L.x,z:L.z,title:L.name+' · '+L.hi,hi:L.hi+' — दिल्ली धरोहर पोस्टकार्ड',en:L.desc};break}
  }
 }
 nearbyInteract=best
 const el=$('interactPrompt')
 if(el){
  if(best&&!paused&&!photoMode&&(onFoot||abs(speed)<3.5)){
   el.hidden=false
   el.textContent=sittingBench===best?'[F] Stand up':`[F] ${best.title}`
  }else if(onFoot&&hypot(walkX-x,walkZ-z)<4.5&&!paused&&!photoMode){
   el.hidden=false;el.textContent='[F] Mount Bullet 350'
  }else{
   el.hidden=true
  }
 }
}
function update(dt){
 prevX=x;prevZ=z;prevYaw=yaw
 moveCars(dt)
 if(onFoot){
  const held=(a,b)=>keys.has(a)||keys.has(b)
  const moveF=Number(held('w','arrowup'))-Number(held('s','arrowdown'))
  const turn=Number(held('d','arrowright'))-Number(held('a','arrowleft'))
  const sprint=keys.has('shift')
  if(moveF!==0){
   sittingBench=null
   walkYaw+=turn*dt*2.4
   const sp=(sprint?4.6:2.25)*moveF
   const nx=walkX+sin(walkYaw)*sp*dt,nz=walkZ-cos(walkYaw)*sp*dt
   if(Math.max(abs(nx),abs(nz))<960){walkX=nx;walkZ=nz}
   walkPhase+=abs(sp)*dt*3.4
  }else if(turn!==0&&!sittingBench){
   walkYaw+=turn*dt*2.6
  }
  checkDiscovery(walkX,walkZ)
  updateInteractables()
  return
 }
 if(crash>0){
  crash-=dt
  if(crash<=0){crash=0;x=lastSafe.x;z=lastSafe.z;yaw=lastSafe.yaw;park()
   releaseGas=keys.has('w')||keys.has('arrowup')
   if(releaseGas)notify('Release the throttle to ride again')}
  return
 }
 grace-=dt
 const held=(a,b)=>keys.has(a)||keys.has(b)
 if(!held('w','arrowup'))releaseGas=false
 const gas=!releaseGas&&held('w','arrowup'),back=held('s','arrowdown'),brake=keys.has(' ')
 const turn=Number(held('d','arrowright'))-Number(held('a','arrowleft'))
 if(gas||back){started=true;$('help').style.opacity=0}
 const v=abs(speed)
 if(back&&speed<=.01&&!gas&&!brake)reverseDelay+=dt
 else reverseDelay=0
 const reversing=reverseDelay>.45
 const stopping=brake||(back&&!reversing)||(gas&&speed<0)
 pressure=damp(pressure,stopping?1:0,stopping?13:19,dt)
 throttle=damp(throttle,gas&&!stopping?1:0,gas?6:13,dt)
 if(v<.1&&!gas)gear=0
 else if(gear===0)gear=1
 if(gear>0&&gear<5&&v>gears[gear]){gear++;shift=.15}
 else if(gear>1&&v<gears[gear-1]*.77){gear--;shift=.09}
 shift=Math.max(0,shift-dt)
 rpm=damp(rpm,Math.max(950,v*4650/gears[gear||1]+throttle*420),10,dt)
 const realistic=handlingMode==='realistic'
 const drive=(shift>0?.12:1)*throttle*[0,5.3,4.4,3.85,3.25,2.8][gear]*(realistic?1.04:1)
 const drag=.22+.00245*v*v+.67*(1-throttle)
 const traction=1-.28*wetness*(realistic?1.25:.85)
 const lateral=abs(Math.tan(lean))*9.81
 const decel=pressure*Math.sqrt(Math.max(16,(9.3*traction)**2-lateral**2))
 const previous=speed
 if(stopping||(!gas&&!reversing))speed=Math.sign(speed)*Math.max(0,v-(drag+decel)*dt)
 else if(reversing)speed=Math.max(-1.65,speed-1.55*dt)
 else speed=Math.min(32,Math.max(0,speed+(drive-drag-decel)*dt))
 // Limit cornering force as speed increases. Lean follows lateral acceleration.
 const grip=(7.4-2.5*pressure)*traction*(realistic?.94:1)
 const lock=Math.atan(wheelbase*grip/(9+v*v))
 steer=damp(steer,turn*lock,turn?(realistic?6.2:7.6):10,dt)
 steer=Math.max(-lock,Math.min(lock,steer))
 const rate=speed*Math.tan(steer)/wheelbase
 const targetLean=-Math.atan(rate*speed/9.81)*(realistic?1.12:1)
 leanVelocity+=((targetLean-lean)*76-15*leanVelocity)*dt
 lean+=leanVelocity*dt
 const accel=(speed-previous)/Math.max(dt,1e-4)
 pitch=damp(pitch,-accel*.004*(realistic?1.28:1),8,dt)
 suspOffset=damp(suspOffset,-pressure*.022+throttle*.012,11,dt)
 planted=damp(planted,v<.65?1:0,7,dt)
 const mid=yaw+rate*dt*.5
 let nx=x+sin(mid)*speed*dt,nz=z-cos(mid)*speed*dt
 yaw+=rate*dt
 chase=damp(chase,yaw,7+v*.24,dt)
 const blocked=!allowed(nx,nz)
 const hit=grace<=0&&started&&collision(nx,nz)
 if(blocked||hit){
  if(v>10||hit){
   // Rewind along the actual route so a second attempt has steering room.
   lastSafe=breadcrumbs[0]||lastSafe
   crash=1.45;warning='';notify('Bike down · Recovering')
   speed=0
  }else{
   // A side scrape redirects the bike along the curb where there is room.
   const slideX=allowed(nx,z),slideZ=allowed(x,nz)
   if(slideX&&abs(nx-x)>abs(nz-z)*.35)x=nx
   else if(slideZ&&abs(nz-z)>abs(nx-x)*.35)z=nz
   else speed=0
   speed*=Math.exp(-5*dt)
  }
 }else{
  x=nx;z=nz;travel+=speed*dt
  for(let wheel of wheels)wheel.rotation.x=-travel/.342
  if(hypot(x-lastSafe.x,z-lastSafe.z)>3&&!collision(x,z)){
   breadcrumbs.push(lastSafe)
   if(breadcrumbs.length>9)breadcrumbs.shift()
   lastSafe={x,z,yaw}
  }
 }
 checkDiscovery(x,z)
 updateInteractables()
}
let lastSafe={x,z,yaw}
function view(dt=0,alpha=1){
 const rx=prevX+(x-prevX)*alpha,rz=prevZ+(z-prevZ)*alpha,ry=prevYaw+(yaw-prevYaw)*alpha
 bike.position.set(rx,0,rz);bike.rotation.y=-ry
 if(onFoot){
  walkerHero.visible=camMode!==3||photoMode
  walkerHero.position.set(walkX,sittingBench?.45:abs(sin(walkPhase))*.025,walkZ)
  walkerHero.rotation.y=-walkYaw
  const stride=sittingBench?0:(keys.has('w')||keys.has('arrowup')||keys.has('s')||keys.has('arrowdown'))?sin(walkPhase):0
  wLegs[0].rotation.x=sittingBench?-1.35:.44*stride
  wLegs[1].rotation.x=sittingBench?-1.35:-.44*stride
  wArms[0].rotation.x=sittingBench?-.35:-.32*stride
  wArms[1].rotation.x=sittingBench?-.35:.32*stride
  rider.rotation.z=.08;rider.position.y=0
  follow(dt,walkX,walkZ,walkYaw)
  sky.position.copy(camera.position)
  if(hypot(walkX-shadowX,walkZ-shadowZ)>12){
   shadowX=walkX;shadowZ=walkZ
   sun.target.position.set(walkX,0,walkZ)
   sun.position.set(walkX+uSunDir.value.x*135,Math.max(18,uSunDir.value.y*135),walkZ+uSunDir.value.z*135)
   renderer.shadowMap.needsUpdate=true
  }
  return
 }
 walkerHero.visible=false
 const fall=crash?ease((1.45-crash)/.47):0
 rider.rotation.z=crash?1.37*fall:lean
 rider.position.y=fall*.19
 vibTime+=dt
 const vib=steady||crash?0:sin(vibTime*rpm*.09)*.0018*(.4+throttle*.6)
 chassis.position.y=suspOffset+vib
 chassis.rotation.x=-pitch
 fork.rotation.y=-steer
 lamp.material.emissiveIntensity=pressure*2.6+.6+uNight.value*.4
 if(intro>=duration)pose(1)
 follow(dt,rx,rz,ry)
 sky.position.copy(camera.position)
 if(hypot(rx-shadowX,rz-shadowZ)>12){
  shadowX=rx;shadowZ=rz
  sun.target.position.set(rx,0,rz)
  sun.position.set(rx+uSunDir.value.x*135,Math.max(18,uSunDir.value.y*135),rz+uSunDir.value.z*135)
  renderer.shadowMap.needsUpdate=true
 }
}
function changeView(){
 camMode=(camMode+1)%4
 notify(['Chase camera','Close camera','Wide camera','Helmet POV'][camMode])
}
$('view').onclick=changeView
$('steady').checked=steady
$('steady').onchange=()=>{steady=$('steady').checked;resetRig()}
let customDest=null,selectedLandmark=0,lastRouteX=Infinity,lastRouteZ=Infinity,lastRouteGoal=''
function getNavGoal(){
 const px=onFoot?walkX:x,pz=onFoot?walkZ:z
 if(customDest)return customDest
 if(target>=0&&stops[target])return {name:stops[target][0],x:stops[target][1],z:stops[target][2]}
 return null
}
function drawMap(full=false){
 let canvas=$(full?'atlas':'mini'),ctx=canvas.getContext('2d'),size=canvas.width,k=full?.31:1.14
 const px=onFoot?walkX:x,pz=onFoot?walkZ:z,pyaw=onFoot?walkYaw:yaw
 ctx.save();ctx.fillStyle='#385449';ctx.fillRect(0,0,size,size)
 ctx.translate(size/2,size/2);ctx.scale(k,k)
 if(!full){ctx.rotate(-pyaw);ctx.translate(-px,-pz)}

 ctx.drawImage(ground.canvas,-1024,-1024,2048,2048)
 const goal=getNavGoal()
 if(goal){
  const gKey=goal.name+':'+goal.x+','+goal.z
  if(hypot(px-lastRouteX,pz-lastRouteZ)>18||lastRouteGoal!==gKey){
   lastRouteX=px;lastRouteZ=pz;lastRouteGoal=gKey
   if(!navPath.length)navPath=computeRoute(px,pz,goal.x,goal.z)
   requestRouteAsync(px,pz,goal.x,goal.z,pts=>{navPath=pts})
  }
  if(navPath.length>1){
   ctx.save();ctx.strokeStyle='#ff8c3a';ctx.lineWidth=full?9:6;ctx.lineCap='round';ctx.lineJoin='round'
   ctx.setLineDash?.([12,8]);ctx.beginPath();ctx.moveTo(navPath[0][0],navPath[0][1])
   for(let i=1;i<navPath.length;i++)ctx.lineTo(navPath[i][0],navPath[i][1])
   ctx.stroke();ctx.restore()
  }
 }else navPath=[]
 function dot(X,Z,r,c){ctx.fillStyle=c;ctx.beginPath();ctx.arc(X,Z,r,0,2*pi);ctx.fill()}
 for(let i=0;i<LANDMARKS.length;i++){
  const L=LANDMARKS[i],isSel=(goal&&goal.x===L.x&&goal.z===L.z)||(i===target&&!customDest),isFound=i<5?visited.has(i):postcards.has(i)
  dot(L.x,L.z,full?15:12,'#132032');dot(L.x,L.z,full?10:8,isSel?'#ff641d':isFound?'#54dc8e':'#fff')
  if(full){
   ctx.font='bold 30px Arial';ctx.textAlign='center';ctx.fillStyle='white'
   ctx.strokeStyle='#121a29';ctx.lineWidth=6;ctx.strokeText(L.name.split(' · ')[0],L.x,L.z+50);ctx.fillText(L.name.split(' · ')[0],L.x,L.z+50)
  }
 }
 if(onFoot){
  dot(x,z,11,'#182436');dot(x,z,7,'#f3c14b')
 }
 ctx.translate(px,pz);ctx.rotate(pyaw);ctx.beginPath();ctx.moveTo(0,-18);ctx.lineTo(12,13);ctx.lineTo(0,7);ctx.lineTo(-12,13);ctx.closePath()
 ctx.lineWidth=3;ctx.strokeStyle='white';ctx.stroke();ctx.fillStyle='#1284ed';ctx.fill();ctx.restore()
}
// Check the predicted arc at increasing distances using the current front wheel angle.
function roadHint(){
 if(onFoot||crash||speed<5||abs(steer)>.26)return ''
 const range=speed*.75+speed*speed/15+4
 const curve=Math.tan(steer)/wheelbase
 for(let d=2;d<range;d+=2){
  const h=curve*d*.5
  const chord=abs(h)<.0001?d:d*sin(h)/h
  const X=x+sin(yaw+h)*chord,Z=z-cos(yaw+h)*chord
  if(!allowed(X,Z)){
   if(Math.max(abs(X),abs(Z))>960)return 'Map edge · Turn back'
   if(hypot(X-161,Z-9)<63)return 'Canopy circle · Brake and turn'
   return 'Road edge · Slow down'
  }
 }
 return ''
}
function hud(){
 warning=roadHint()
 $('caution').textContent=warning
 drawMap()
 const px=onFoot?walkX:x,pz=onFoot?walkZ:z
 const goal=getNavGoal()
 const X=goal?goal.x:0,Z=goal?goal.z:0
 $('target').textContent=goal?goal.name:'Free ride'
 $('distance').textContent=goal?Math.round(hypot(px-X,pz-Z))+' m':(postcards.size+' / '+LANDMARKS.length)
 $('arrow').style.transform='rotate('+(!goal?0:Math.atan2(X-px,Z-pz)-(onFoot?walkYaw:yaw))+'rad)'
 $('speed').textContent=String(Math.round(onFoot?(sittingBench?0:(keys.has('shift')?16:8)):abs(speed)*3.6)).padStart(3,'0')
 $('fill').style.strokeDasharray=(1+(onFoot?12:abs(speed)*3))+' 100'
 $('gear').textContent=onFoot?'W':(speed<0?'R':gear||'N')
 $('count').textContent=visited.size+' / 5 FOUND · '+postcards.size+'/'+LANDMARKS.length+' CARDS'

 $('area').textContent=(onFoot?'[On Foot] ':'')+(street(px,pz).name||(hypot(px,pz)<180?'India Gate':'New Delhi'))
}
let perfVisible=false,postEnabled=true,accum=0
const frameHist=[]
function applyPreset(name){
 quality=PRESETS[name]?name:'high'
 const p=PRESETS[quality]
 drawDist=p.drawDist;trafficMax=p.trafficMax
 reflections=p.refl&&innerWidth>=700
 postEnabled=p.bloom
 if($('reflections'))$('reflections').checked=reflections
 if($('postfx'))$('postfx').checked=postEnabled
 if(sun.shadow.mapSize.x!==p.shadow){
  sun.shadow.mapSize.set(p.shadow,p.shadow)
  if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null}
  renderer.shadowMap.needsUpdate=true
 }
 resize()
}
function togglePhoto(force){
 photoMode=force!==undefined?force:!photoMode
 document.body.classList[photoMode?'add':'remove']('photo')
 $('photoHint').hidden=!photoMode
 if(photoMode){paused=true;$('panel').close?.()}
 else{paused=false;rig.photoZoom=1}
}
$('preset').value=quality
$('preset').onchange=e=>applyPreset(e.target.value)
$('tod').onchange=e=>{todMode=e.target.value;notify('Time: '+e.target.options[e.target.selectedIndex].text)}
$('weather').onchange=e=>{weatherMode=e.target.value;notify('Weather: '+e.target.options[e.target.selectedIndex].text)}
$('handling').onchange=e=>{handlingMode=e.target.value;notify('Handling: '+e.target.value)}
$('postfx').onchange=e=>{postEnabled=e.target.checked}
$('perfToggle').onchange=e=>{perfVisible=e.target.checked;$('perf').hidden=!perfVisible}
$('photoBtn').onclick=()=>togglePhoto(true)
const searchablePlaces=[
 ...LANDMARKS.map((L,i)=>({kind:'landmark',idx:i,label:L.name,x:L.x,z:L.z})),
 ...Array.from(new Map(roads.filter(r=>r[3]&&abs(r[1][0][0])<960&&abs(r[1][0][1])<960).map(r=>[r[3],{kind:'road',idx:-1,label:r[3],x:r[1][0][0],z:r[1][0][1]}])).values()).slice(0,24)
]
function fastTravelTo(px,pz,label){
 const ni=nearestNav(px,pz)
 const [nx,nz]=navNodes[ni]||[px,pz]
 onFoot=false;sittingBench=null;torso.visible=true;limbs.forEach(m=>m.visible=true);walkerHero.visible=false
 x=nx;z=nz;crash=0;park();lastSafe={x,z,yaw}
 checkDiscovery(x,z);notify('Arrived at '+label)
}
function renderMapChoices(q=''){
 if(!$('choices'))return
 $('choices').replaceChildren()
 const query=q.trim().toLowerCase()
 const items=query
  ?searchablePlaces.filter(p=>p.label.toLowerCase().includes(query)).slice(0,12)
  :searchablePlaces.slice(0,LANDMARKS.length)
 items.forEach(item=>{
  const btn=document.createElement('button')
  const isFound=item.kind==='landmark'&&(item.idx<5?visited.has(item.idx):postcards.has(item.idx))
  btn.textContent=(isFound?'✓ ':(item.kind==='road'?'⌖ ':'○ '))+item.label
  const goal=getNavGoal()
  if(goal&&goal.x===item.x&&goal.z===item.z)btn.className='selected'
  btn.onclick=()=>{
   if(item.kind==='landmark'&&item.idx<5){target=item.idx;customDest=null;selectedLandmark=item.idx}
   else{customDest={name:item.label,x:item.x,z:item.z};if(item.idx>=0)selectedLandmark=item.idx}
   lastRouteX=Infinity;drawMap(true);resume()
  }
  $('choices').append(btn)
 })
}
function closeCard(){
 activeCard=null
 if($('cardBox'))$('cardBox').hidden=true
}
function openCard(item){
 activeCard=item
 if(!$('cardBox'))return
 $('cardBox').hidden=false
 $('cardTag').textContent=(item.type||'DELHI').toUpperCase()+' · EXPLORE'
 $('cardTitle').textContent=item.title
 $('cardBody').textContent=dlgLang==='hi'?item.hi:item.en
 if($('cardActions')){
  $('cardActions').replaceChildren()
  const langBtn=document.createElement('button')
  langBtn.textContent=dlgLang==='hi'?'English':'हिन्दी'
  langBtn.onclick=()=>{dlgLang=dlgLang==='hi'?'en':'hi';openCard(item)}
  const okBtn=document.createElement('button')
  okBtn.textContent=item.type==='stall'?'Order & Enjoy':(item.type==='landmark'?'Collect Postcard':'Close')
  okBtn.onclick=()=>{
   if(item.idx!==undefined)postcards.add(item.idx)
   notify(item.type==='stall'?'Tasted '+item.title.split(' · ')[0]+' — refreshing!':item.type==='landmark'?'Saved landmark postcard':'Resuming exploration')
   closeCard()
  }
  $('cardActions').append(langBtn,okBtn)
 }
 if(audio&&audible&&!paused)playChime()
}
function toggleWalk(){
 if(activeCard){closeCard();return}
 if(onFoot){
  if(sittingBench){sittingBench=null;notify('Standing');return}
  const bikeDist=hypot(walkX-x,walkZ-z)
  if(nearbyInteract&&nearbyInteract.type!=='landmark'&&hypot(walkX-nearbyInteract.x,walkZ-nearbyInteract.z)<bikeDist){
   if(nearbyInteract.type==='bench'){sittingBench=nearbyInteract;walkX=nearbyInteract.x;walkZ=nearbyInteract.z;walkYaw=nearbyInteract.ry||0}
   openCard(nearbyInteract);return
  }
  if(bikeDist<4.8){
   onFoot=false;sittingBench=null;torso.visible=true;limbs.forEach(m=>m.visible=true)
   walkerHero.visible=false;rider.rotation.z=0;notify('Mounted motorcycle');return
  }
  if(nearbyInteract){openCard(nearbyInteract);return}
  notify('Walk back to bike ('+Math.round(hypot(walkX-x,walkZ-z))+' m) to mount')
 }else{
  if(abs(speed)>=3.5){notify('Slow down below 12 km/h to dismount');return}
  if(nearbyInteract&&nearbyInteract.type==='stall'){openCard(nearbyInteract);return}
  speed=0;onFoot=true;sittingBench=null
  walkX=x-cos(yaw)*1.05;walkZ=z-sin(yaw)*1.05;walkYaw=yaw
  torso.visible=false;limbs.forEach(m=>m.visible=false)
  notify('Walking mode · WASD walk, Shift sprint, F interact/mount')
 }
}
if($('trafficDensity'))$('trafficDensity').onchange=e=>{
 trafficMult=e.target.value==='low'?.4:e.target.value==='medium'?.72:1
 notify('Traffic: '+e.target.value)
}
if($('pedDensity'))$('pedDensity').onchange=e=>{
 pedMult=e.target.value==='low'?.4:e.target.value==='medium'?.72:1
 notify('Pedestrians: '+e.target.value)
}
if($('volEngine'))$('volEngine').oninput=e=>{engVol=Number(e.target.value)}
if($('volEnv'))$('volEnv').oninput=e=>{envVol=Number(e.target.value)}
if($('volDlg'))$('volDlg').oninput=e=>{dlgVol=Number(e.target.value)}
if($('mapSearch'))$('mapSearch').oninput=e=>renderMapChoices(e.target.value)
if($('fastTravel'))$('fastTravel').onclick=()=>{
 const g=getNavGoal()||LANDMARKS[selectedLandmark]||LANDMARKS[0]
 resume();fastTravelTo(g.x,g.z,g.name)
}
function openPanel(map){
 if(paused&&!photoMode){resume();return}
 if(photoMode)togglePhoto(false)
 closeCard()
 paused=true;keys.clear();rig.pointer=null
 $('steadyRow').hidden=map;$('reflectionRow').hidden=map;$('replay').hidden=map
 $('settings').hidden=map;$('photoBtn').hidden=map
 if($('mapSearch'))$('mapSearch').hidden=!map
 if($('fastTravel'))$('fastTravel').hidden=!map
 $('heading').textContent=map?'Explore Delhi':'Ride paused'
 $('atlas').hidden=!map;$('choices').replaceChildren()
 if(map){
  if($('mapSearch'))$('mapSearch').value=''
  drawMap(true);renderMapChoices('')
 }else{
  let button=document.createElement('button');button.textContent='Reset bike'
  button.onclick=()=>{reset();lastSafe={x,z,yaw};resume()};$('choices').append(button)
 }
 $('panel').showModal()
}
function resume(){paused=false;$('panel').close()}
$('panel').oncancel=e=>{e.preventDefault();resume()}
$('mapBtn').onclick=()=>openPanel(true);$('resume').onclick=resume;$('pause').onclick=()=>openPanel(false)
let audio,engine,subEng,engFilter,volume,windGain,rainGain,brakeGain,trafficHumGain,marketGain,audible=false,nextHorn=4,nextBird=3
let engVol=.8,envVol=.8,dlgVol=.8
function initAudio(){
 audio=new AudioContext()
 engine=audio.createOscillator();engine.type='sawtooth'
 subEng=audio.createOscillator();subEng.type='triangle'
 engFilter=audio.createBiquadFilter();engFilter.type='lowpass';engFilter.frequency.value=280;engFilter.Q.value=2.5
 volume=audio.createGain();volume.gain.value=0
 engine.connect(engFilter);subEng.connect(engFilter);engFilter.connect(volume).connect(audio.destination)
 engine.start();subEng.start()
 // Shared looping noise buffer for wind, tyre hiss, traffic hum, market chatter, and rain ambience.
 const nLen=audio.sampleRate*2,buf=audio.createBuffer(1,nLen,audio.sampleRate),ch=buf.getChannelData(0)
 for(let i=0;i<nLen;i++)ch[i]=Math.random()*2-1
 const mkNoise=(type,freq,q=1)=>{
  const src=audio.createBufferSource();src.buffer=buf;src.loop=true
  const f=audio.createBiquadFilter();f.type=type;f.frequency.value=freq;f.Q.value=q
  const g=audio.createGain();g.gain.value=0
  src.connect(f).connect(g).connect(audio.destination);src.start();return g
 }
 windGain=mkNoise('bandpass',420,.7)
 rainGain=mkNoise('highpass',1800,.5)
 brakeGain=mkNoise('bandpass',1350,2.2)
 trafficHumGain=mkNoise('lowpass',165,1.2)
 marketGain=mkNoise('bandpass',760,1.4)
}
function chirpHorn(isPlayer=false){
 if(!audio||!audible||paused)return
 const now=audio.currentTime,o=audio.createOscillator(),g=audio.createGain(),p=audio.createStereoPanner?audio.createStereoPanner():null
 o.type=isPlayer?'triangle':'sawtooth';o.frequency.value=isPlayer?415:(340+Math.random()*130)
 const amp=(isPlayer?.048:.014)*envVol
 g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(amp,now+.03);g.gain.exponentialRampToValueAtTime(.0001,now+(isPlayer?.28:.22))
 if(p){p.pan.value=isPlayer?0:(Math.random()*1.6-.8);o.connect(g).connect(p).connect(audio.destination)}
 else o.connect(g).connect(audio.destination)
 o.start(now);o.stop(now+.3)
}
function chirpBird(){
 if(!audio||!audible||paused||uNight.value>.5||rainAmt>.35)return
 const now=audio.currentTime,o=audio.createOscillator(),g=audio.createGain()
 o.type='sine';const base=1950+Math.random()*750
 o.frequency.setValueAtTime(base,now);o.frequency.exponentialRampToValueAtTime(base*1.28,now+.09)
 const amp=.008*envVol
 g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(amp,now+.03);g.gain.exponentialRampToValueAtTime(.0001,now+.16)
 o.connect(g).connect(audio.destination);o.start(now);o.stop(now+.18)
}
function playChime(){
 if(!audio||!audible)return
 const now=audio.currentTime,o=audio.createOscillator(),g=audio.createGain()
 o.type='sine';o.frequency.setValueAtTime(587,now);o.frequency.setValueAtTime(880,now+.08)
 g.gain.setValueAtTime(.0001,now);g.gain.exponentialRampToValueAtTime(.03*dlgVol,now+.04);g.gain.exponentialRampToValueAtTime(.0001,now+.25)
 o.connect(g).connect(audio.destination);o.start(now);o.stop(now+.27)
}
function honk(){
 const px=onFoot?walkX:x,pz=onFoot?walkZ:z
 for(const p of walkers){if(hypot(p.X-px,p.person.position.z-pz)<28)p.react=2.2}
 chirpHorn(true);notify('Horn!')
}
$('sound').onclick=()=>{
 if(!audio)initAudio()
 audio.resume();audible=!audible
 $('waves').setAttribute('d',audible?'M16 8q4 4 0 8M19 5q7 7 0 14':'m16 9 6 6m0-6-6 6')
}
onkeydown=e=>{
 if(typeof document!=='undefined'&&document.activeElement&&document.activeElement.id==='mapSearch')return
 let k=e.key.toLowerCase()
 if(k==='f3'){e.preventDefault();perfVisible=!perfVisible;$('perf').hidden=!perfVisible;if($('perfToggle'))$('perfToggle').checked=perfVisible;return}
 if(k==='p'&&intro>=duration){e.preventDefault();togglePhoto();return}
 if(photoMode){if(k==='escape')togglePhoto(false);return}
 if(paused&&k!=='m')return
 if([' ','arrowleft','arrowright','arrowup','arrowdown'].includes(k))e.preventDefault()
 if(e.repeat)return
 if(intro<duration){
  skip()
  if(!['arrowup','w','arrowdown','s'].includes(k))return
 }
 if(k==='m'||k==='escape'){if(activeCard)closeCard();else openPanel(k==='m')}
 else if(k==='c'&&!paused)changeView()
 else if(k==='v')$('sound').click()
 else if(k==='h'&&!paused)honk()
 else if((k==='f'||k==='e')&&!paused)toggleWalk()
 else if(k==='t'&&!paused){
  const list=['morning','afternoon','golden','sunset','night']
  todMode=list[(list.indexOf(todMode)+1)%list.length];$('tod').value=todMode
  notify('Time: '+($('tod').options?.[$('tod').selectedIndex]?.text||todMode))
 }else if(k==='y'&&!paused){
  const list=['clear','cloudy','rain','haze']
  weatherMode=list[(list.indexOf(weatherMode)+1)%list.length];$('weather').value=weatherMode
  notify('Weather: '+($('weather').options?.[$('weather').selectedIndex]?.text||weatherMode))
 }else if(!paused){
  if(k==='r'){reset();lastSafe={x,z,yaw};notify('Bike reset')}
  keys.add(k)
 }
}
onkeyup=e=>{
 const k=e.key.toLowerCase()
 keys.delete(k)
 if(k==='arrowup'||k==='w')releaseGas=false
}
onblur=()=>{keys.clear();rig.pointer=null;if(started&&!paused)openPanel(false)}
for(let el of document.querySelectorAll('[data-key]')){
 el.onpointerdown=e=>{el.setPointerCapture(e.pointerId);keys.add(el.dataset.key)}
 el.onlostpointercapture=()=>keys.delete(el.dataset.key)
}
if($('tHorn'))$('tHorn').onclick=()=>honk()
if($('tWalk'))$('tWalk').onclick=()=>toggleWalk()
if($('tCam'))$('tCam').onclick=()=>changeView()
if($('tMap'))$('tMap').onclick=()=>openPanel(true)
if($('tReset'))$('tReset').onclick=()=>{reset();lastSafe={x,z,yaw};notify('Bike reset')}
const bloom={enabled:false,hdr:null,a:null,b:null,cam:new T.OrthographicCamera(-1,1,1,-1,0,1),scene:new T.Scene(),quad:null,bright:null,blur:null,comp:null}
function initBloom(){
 if(!renderer.capabilities?.isWebGL2||!renderer.setRenderTarget||!renderer.extensions)return
 if(!renderer.extensions.has('EXT_color_buffer_float')&&!renderer.extensions.has('EXT_color_buffer_half_float'))return
 const opts={type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:true}
 const bOpts={type:T.HalfFloatType,minFilter:T.LinearFilter,magFilter:T.LinearFilter,depthBuffer:false}
 bloom.hdr=new T.WebGLRenderTarget(1,1,opts)
 bloom.a=new T.WebGLRenderTarget(1,1,bOpts)
 bloom.b=new T.WebGLRenderTarget(1,1,bOpts)
 const vs='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}'
 bloom.bright=new T.ShaderMaterial({uniforms:{tSrc:{value:null}},depthTest:false,depthWrite:false,vertexShader:vs,fragmentShader:`
  varying vec2 vUv;uniform sampler2D tSrc;
  void main(){
   vec3 c=texture2D(tSrc,vUv).rgb;
   float br=max(c.r,max(c.g,c.b));
   float w=smoothstep(.92,1.65,br);
   gl_FragColor=vec4(c*w*.55,1.);
  }`})
 bloom.blur=new T.ShaderMaterial({uniforms:{tSrc:{value:null},dir:{value:new T.Vector2()}},depthTest:false,depthWrite:false,vertexShader:vs,fragmentShader:`
  varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 dir;
  void main(){
   vec3 sum=texture2D(tSrc,vUv).rgb*.227027;
   sum+=(texture2D(tSrc,vUv+dir*1.384615).rgb+texture2D(tSrc,vUv-dir*1.384615).rgb)*.316216;
   sum+=(texture2D(tSrc,vUv+dir*3.230769).rgb+texture2D(tSrc,vUv-dir*3.230769).rgb)*.070270;
   gl_FragColor=vec4(sum,1.);
  }`})
 bloom.comp=new T.ShaderMaterial({uniforms:{tSrc:{value:null},tBloom:{value:null},exposure:{value:1.06}},depthTest:false,depthWrite:false,vertexShader:vs,fragmentShader:`
  varying vec2 vUv;uniform sampler2D tSrc,tBloom;uniform float exposure;
  vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
  void main(){
   vec3 c=texture2D(tSrc,vUv).rgb+texture2D(tBloom,vUv).rgb*.26;
   c*=exposure;
   c=aces(c);
   vec2 d=vUv-.5;
   c*=1.-dot(d,d)*.16;
   gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);
  }`})
 bloom.quad=new T.Mesh(new T.PlaneGeometry(2,2),bloom.comp)
 bloom.scene.add(bloom.quad)
 bloom.enabled=true
}
initBloom()
// Optional WebGL 2 hardware GPU timing query + shader precompilation.
const glCtx=renderer.getContext?.()
const timerExt=renderer.capabilities?.isWebGL2&&glCtx?.getExtension?.('EXT_disjoint_timer_query_webgl2')
let gpuQuery=null,gpuMs=0
function pollGpuTimer(){
 if(!timerExt||!gpuQuery)return
 if(glCtx.getQueryParameter(gpuQuery,glCtx.QUERY_RESULT_AVAILABLE)){
  if(!glCtx.getParameter(timerExt.GPU_DISJOINT_EXT)){
   gpuMs=glCtx.getQueryParameter(gpuQuery,glCtx.QUERY_RESULT)/1e6
  }
  glCtx.deleteQuery(gpuQuery);gpuQuery=null
 }
}
function renderFrame(){
 pollGpuTimer()
 const canQuery=timerExt&&!gpuQuery&&perfVisible
 if(canQuery){gpuQuery=glCtx.createQuery();glCtx.beginQuery(timerExt.TIME_ELAPSED_EXT,gpuQuery)}
 if(!bloom.enabled||!postEnabled){
  renderer.render(scene,camera)
  if(canQuery)glCtx.endQuery(timerExt.TIME_ELAPSED_EXT)
  return
 }
 renderer.getDrawingBufferSize(screenSize.value)
 const w=Math.max(2,Math.round(screenSize.value.x)),h=Math.max(2,Math.round(screenSize.value.y))
 if(bloom.hdr.width!==w||bloom.hdr.height!==h){
  bloom.hdr.setSize(w,h)
  bloom.a.setSize(Math.max(2,w>>2),Math.max(2,h>>2))
  bloom.b.setSize(Math.max(2,w>>2),Math.max(2,h>>2))
 }
 const prevTM=renderer.toneMapping
 renderer.toneMapping=T.NoToneMapping
 renderer.setRenderTarget(bloom.hdr)
 renderer.render(scene,camera)
 bloom.quad.material=bloom.bright
 bloom.bright.uniforms.tSrc.value=bloom.hdr.texture
 renderer.setRenderTarget(bloom.a)
 renderer.render(bloom.scene,bloom.cam)
 bloom.quad.material=bloom.blur
 bloom.blur.uniforms.tSrc.value=bloom.a.texture
 bloom.blur.uniforms.dir.value.set(1/bloom.a.width,0)
 renderer.setRenderTarget(bloom.b)
 renderer.render(bloom.scene,bloom.cam)
 bloom.blur.uniforms.tSrc.value=bloom.b.texture
 bloom.blur.uniforms.dir.value.set(0,1/bloom.a.height)
 renderer.setRenderTarget(bloom.a)
 renderer.render(bloom.scene,bloom.cam)
 bloom.quad.material=bloom.comp
 bloom.comp.uniforms.tSrc.value=bloom.hdr.texture
 bloom.comp.uniforms.tBloom.value=bloom.a.texture
 renderer.setRenderTarget(null)
 renderer.render(bloom.scene,bloom.cam)
 renderer.toneMapping=prevTM
 if(canQuery)glCtx.endQuery(timerExt.TIME_ELAPSED_EXT)
}
let last=performance.now(),lastHud=-Infinity,lastAdapt=0
const adaptHist=[]
function updatePerf(frameMs,cpuMs){
 adaptHist.push(frameMs);if(adaptHist.length>150)adaptHist.shift()
 if(adaptHist.length===150&&quality!=='low'&&performance.now()-lastAdapt>15000){
  const avgAdapt=adaptHist.reduce((s,v)=>s+v,0)/adaptHist.length
  if(avgAdapt>36){
   const order=['cinematic','high','medium','low']
   const nxt=order[Math.min(order.length-1,order.indexOf(quality)+1)]
   if(nxt&&nxt!==quality){
    lastAdapt=performance.now();adaptHist.length=0
    applyPreset(nxt);if($('preset'))$('preset').value=quality
    notify('Adaptive quality: '+quality.toUpperCase())
   }
  }
 }
 if(!perfVisible)return
 frameHist.push(frameMs);if(frameHist.length>90)frameHist.shift()
 const sorted=[...frameHist].sort((a,b)=>b-a)
 const p99=sorted[Math.max(0,Math.floor(sorted.length*.01))]||frameMs
 const avg=frameHist.reduce((s,v)=>s+v,0)/frameHist.length
 const info=renderer.info
 const heap=typeof performance!=='undefined'&&performance.memory?(performance.memory.usedJSHeapSize/1048576).toFixed(0)+' MB':'n/a'
 const gpuStr=gpuMs>0?gpuMs.toFixed(1)+' ms':'n/a'
 $('perf').textContent=
  `PRESET ${quality.toUpperCase()} | ${Math.round(1000/avg)} FPS (1% low ${Math.round(1000/p99)})\n`+
  `FRAME ${frameMs.toFixed(1)} ms | CPU ${cpuMs.toFixed(1)} ms | GPU ${gpuStr}\n`+
  `DRAW ${info.render.calls} | TRIS ${(info.render.triangles/1000).toFixed(1)}k | HEAP ${heap}\n`+
  `CHUNKS ${activeChunks}/${worldChunks.size} | VEH ${activeCars} | PED ${activeWalkers}\n`+
  `GEO ${info.memory.geometries} | TEX ${info.memory.textures}`
}
function frame(now){
 const frameStart=performance.now()
 let dt=Math.min(.08,Math.max(0,(now-last)/1000));last=now
 if(audio){
  const activeSound=audible&&!paused
  const f=rpm/60*2.1
  engine.frequency.setTargetAtTime(f,audio.currentTime,.06)
  subEng.frequency.setTargetAtTime(f*.5,audio.currentTime,.06)
  engFilter.frequency.setTargetAtTime(220+throttle*480+rpm*.09,audio.currentTime,.06)
  volume.gain.setTargetAtTime(activeSound&&!onFoot?(.042+.055*throttle)*engVol:0,audio.currentTime,.04)
  windGain.gain.setTargetAtTime(activeSound&&!onFoot?clamp((abs(speed)-6)/26)*.045*envVol:0,audio.currentTime,.08)
  rainGain.gain.setTargetAtTime(activeSound?rainAmt*.038*envVol:0,audio.currentTime,.12)
  brakeGain.gain.setTargetAtTime(activeSound&&!onFoot&&abs(speed)>3?(pressure*(.02+.02*wetness)*envVol):0,audio.currentTime,.05)
  const px=onFoot?walkX:x,pz=onFoot?walkZ:z
  let minCarD=99,minStallD=99
  for(let i=0;i<traffic.length;i++){
   if(!traffic[i].car.visible)continue
   const d=hypot(traffic[i].car.position.x-px,traffic[i].car.position.z-pz)
   if(d<minCarD)minCarD=d
  }
  for(let i=0;i<INTERACTABLES.length;i++){
   if(INTERACTABLES[i].type!=='stall')continue
   const d=hypot(INTERACTABLES[i].x-px,INTERACTABLES[i].z-pz)
   if(d<minStallD)minStallD=d
  }
  trafficHumGain?.gain.setTargetAtTime(activeSound&&minCarD<36?(1-minCarD/36)*.024*envVol:0,audio.currentTime,.12)
  marketGain?.gain.setTargetAtTime(activeSound&&minStallD<28?(1-minStallD/28)*.016*dlgVol:0,audio.currentTime,.15)
  if(activeSound&&(nextHorn-=dt)<=0){nextHorn=5+Math.random()*9;if(activeCars>0)chirpHorn(false)}
  if(activeSound&&(nextBird-=dt)<=0){nextBird=3+Math.random()*6;if(hypot(x,z)<450)chirpBird()}
 }
 updateEnvironment(dt)
 if(!paused){
  if(toast>0&&(toast-=dt)<=0)$('notice').textContent=''
  if(intro<duration){
   intro+=dt
   moveCars(dt);view()
   if(intro>=duration){skip();hud()}
   else fly()
   projection();renderFrame();requestAnimationFrame(frame);return
  }
  accum+=dt
  const step=1/60
  while(accum>=step){update(step);accum-=step}
  view(dt,accum/step);projection();if(now-lastHud>=50){hud();lastHud=now}
  const cpuMs=performance.now()-frameStart
  renderFrame()
  updatePerf(performance.now()-frameStart,cpuMs)
 }else if(photoMode){
  follow(dt);projection();renderFrame()
 }
 requestAnimationFrame(frame)
}
withIDB(db=>{
 try{
  const req=db.transaction('state').objectStore('state').get('save')
  req.onsuccess=()=>{
   const d=req.result;if(!d)return
   for(const i of d.visited||[])visited.add(i)
   for(const i of d.postcards||[])postcards.add(i)
   if(d.quality&&PRESETS[d.quality]){applyPreset(d.quality);if($('preset'))$('preset').value=quality}
  }
 }catch{}
})
if(typeof renderer.compile==='function')renderer.compile(scene,camera)
frame(last)



