const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const THREE={...require('three'),WebGLRenderer:class{shadowMap={};setSize(){}setPixelRatio(){}render(scene,camera){scene.updateMatrixWorld();camera.updateMatrixWorld()}}}
THREE.TextureLoader=class{load(){return new THREE.Texture()}}
const noop=()=>{},ctx=new Proxy({},{get:(_,k)=>k==='createRadialGradient'?()=>({addColorStop:noop}):k==='getImageData'?()=>({data:[]}):noop})
const elements={}
function element(id){return elements[id]??={width:360,style:{},classList:{add:noop,remove:noop},getContext:()=>ctx,append:noop,replaceChildren:noop,showModal:noop,close:noop}}
const env={THREE,materialImages:{sky:'',stone:'',bark:'',leather:'',cloth:''},document:{body:element('body'),getElementById:element,createElement:element,querySelectorAll:()=>[]},devicePixelRatio:1,innerWidth:1366,innerHeight:768,performance,requestAnimationFrame:noop,onresize:null,onblur:null,onkeyup:null,onkeydown:null,assert,console}
vm.runInNewContext(fs.readFileSync('delhi.js','utf8')+';'+fs.readFileSync('app.js','utf8')+`
function run(n){for(let i=0;i<n;i++)update(1/60)}
assert(allowed(x,z))
for(let i=0;i<=130;i++){
 intro=i/10
 fly();projection()
 assert(camera.position.toArray().every(Number.isFinite))
 assert(limbs.every(m=>m.scale.y<1.1))
}
skip();view();hud()
assert.equal($('distance').textContent,'140 m')
assert(abs(torso.position.y-.857)<.001)
for(let i=0;i<circuit;i+=2){
 let [a,b]=along(i)
 assert(allowed(a,b),'bad circuit '+i)
}
keys.add('w')
run(575)
assert(visited.has(0))
assert(x>0, String(x))
openPanel(true);assert(paused);resume();assert(!paused)
for(let i=1;i<5;i++){
 reset();let [,X,Z]=stops[i];x=X;z=Z
 if(i===1){x=103;z=6}
 assert(allowed(x,z),'blocked stop '+i)
 run(1);assert(visited.has(i))
}
assert.equal(target,-1)
reset();yaw=0;speed=22;grace=2
run(35);assert(crash>0);run(100);assert(crash<=0);assert.equal(speed,0)
reset();keys.add('w');keys.add('d');run(45);assert(x>-140);assert(yaw>1.7)
keys.clear();keys.add(' ');run(45);assert.equal(speed,0)
console.log('Passed opening, mount, '+Math.round(circuit)+' m circuit, discovery, map, crash recovery, steering and braking')
// Wheels may contain only concentric rings, spokes and axle parts.
for(let wheel of wheels){
 for(let child of wheel.children)if(child.isInstancedMesh){
  child.computeBoundingBox()
  const bounds=child.boundingBox
  assert(bounds.max.y<.25&&bounds.min.y>-.25&&bounds.max.z<.25&&bounds.min.z>-.25)
 }
}
function brakeDistance(initial){
 keys.clear();reset();speed=initial;keys.add(' ')
 const start=x
 for(let i=0;i<240&&speed>0;i++)update(1/60)
 assert.equal(speed,0)
 return x-start
}
const slow=brakeDistance(10),fast=brakeDistance(20)
console.log('Stops at 36 and 72 km/h (m)',slow.toFixed(2),fast.toFixed(2))
assert(slow>4&&slow<8&&fast>slow*3&&fast<26)
function corner(v,steps){
 keys.clear();reset();speed=v;keys.add('d')
 let before=yaw
 for(let i=0;i<steps;i++)update(.55/steps)
 assert(lean<0&&abs(lean)<.71)
 return (yaw-before)/.55
}
const low=corner(6,66),high=corner(24,66)
assert(low>high*2&&high>0)
assert(abs(corner(6,33)-low)<.04)
console.log('Turn rate at 21.6 and 86.4 km/h (rad/s)',low.toFixed(3),high.toFixed(3))
reset();keys.clear();keys.add('s');run(22);assert.equal(speed,0);run(42);assert(speed<0)
keys.clear();reset();view();const distances=[]
for(let i=0;i<3;i++){changeView();view();distances.push(camera.position.distanceTo(bike.position))}
assert(new Set(distances).size===3)
console.log('Wheel bounds, handling, reverse delay and 3 cameras passed')
function down(key){onkeydown({key,preventDefault(){}})}
function up(key){onkeyup({key})}
keys.clear();reset();intro=1;down('w');run(120)
assert(speed>7)
let warnedAt=0
for(let i=0;i<850&&!crash;i++){
 update(1/60)
 if(!warnedAt&&roadHint().includes('Canopy'))warnedAt=x
}
assert(warnedAt>0&&crash>0)
const hitX=x
run(145)
assert.equal(speed,0)
assert(hitX-x>24&&hitX-warnedAt>40)
console.log('Canopy warning and retry distances in metres',Math.round(hitX-warnedAt),Math.round(hitX-x))
up('w');down('w');run(50);assert(speed>2);up('w')
reset();view()
let sample=V(0,0,0);camera.getWorldDirection(sample)
down('q');view(.015);assert(camera.getWorldDirection(V()).dot(sample)<-.88)
up('q')
const pad={setPointerCapture:()=>{}}
installLook(pad)
pad.onpointerdown({pointerId:4,button:0,clientX:400,clientY:100})
pad.onpointermove({pointerId:4,clientX:760,clientY:159})
for(let i=0;i<60;i++)view(1/60)
assert(abs(rig.angle)>1.5)
pad.onlostpointercapture({pointerId:4})
down('w')
for(let i=0;i<150;i++){update(1/60);view(1/60)}
assert(abs(rig.angle)<.002)
up('w')
function cameraTrace(hz){
 reset();keys.clear();down('w')
 let frames=hz*2
 for(let i=0;i<frames;i++){
  if(i===Math.floor(1.5*hz))down('d')
  let left=1/hz
  while(left>0){let step=Math.min(left,1/60);update(step);left-=step}
  view(1/hz)
 }
 keys.clear()
 assert(lean<-.18&&helmet.rotation.y<0)
 return [yaw-chase,camera.position.clone()]
}
const slowCam=cameraTrace(30),fastCam=cameraTrace(144)
assert(abs(slowCam[0]-fastCam[0])<.012)
assert(slowCam[1].distanceTo(fastCam[1])<.15)
console.log('30/144 Hz camera position delta (m)',slowCam[1].distanceTo(fastCam[1]).toFixed(3))
reset();x=z=yaw=chase=0;camMode=2;view()
assert(rig.arm<5.3&&rig.arm>4)
reset();view();assert(rig.arm>7)
down('Escape');assert(paused);resume()
// Verify graphics presets, weather/ToD transitions, spatial chunks, Helmet POV, Photo Mode and Perf HUD.
applyPreset('low');assert.equal(sun.shadow.mapSize.x,512);assert.equal(trafficMax,10)
applyPreset('high');assert.equal(sun.shadow.mapSize.x,2048);assert.equal(trafficMax,26)
weatherMode='rain';for(let i=0;i<30;i++)updateEnvironment(.1)
assert(wetness>.8&&rainAmt>.8)
weatherMode='clear';for(let i=0;i<40;i++)updateEnvironment(.1)
assert(wetness<.05)
todMode='night';for(let i=0;i<40;i++)updateEnvironment(.1)
assert(uNight.value>.9&&lampGlowMat.emissiveIntensity>1.5)
todMode='golden';for(let i=0;i<40;i++)updateEnvironment(.1)
updateChunks();assert(activeChunks>0&&activeChunks<=worldChunks.size)
camMode=3;reset();view();assert(camera.position.y>1.4&&camera.position.y<1.85)
camMode=0;togglePhoto(true);assert(photoMode&&paused);togglePhoto(false);assert(!photoMode&&!paused)
down('F3');assert(perfVisible);down('F3');assert(!perfVisible)
console.log('Intro hold, orbit, rear view, helmet, pier clearance, presets, weather, ToD, chunks, photo & perf passed')
// Verify Dijkstra navigation, fast travel, walking exploration, cultural interactions, horn, and density settings.
assert(LANDMARKS.length===9&&navNodes.length>20)
const pathPts=computeRoute(-140,-7.7,LANDMARKS[5].x,LANDMARKS[5].z)
assert(pathPts.length>=2&&pathPts[pathPts.length-1][0]===LANDMARKS[5].x)
applyPreset('cinematic');assert.equal(drawDist,1250);applyPreset('high')
reset();skip();keys.clear()
toggleWalk();assert(onFoot&&walkerHero.visible===false)
view(.016);assert(walkerHero.visible===true)
const wx0=walkX,wz0=walkZ
down('w');run(30);up('w')
assert(hypot(walkX-wx0,walkZ-wz0)>0.5)
fastTravelTo(-144,1,'Garam Chai')
assert(!onFoot&&hypot(x+144,z-1)<30)
toggleWalk();assert(onFoot)
walkX=-144;walkZ=1.6;updateInteractables();assert(nearbyInteract&&nearbyInteract.type==='stall')
toggleWalk();assert(activeCard&&activeCard.type==='stall')
closeCard();assert(!activeCard)
honk();assert(walkers.some(w=>w.react>0))
walkX=x;walkZ=z;updateInteractables();toggleWalk();assert(!onFoot)
trafficMult=.4;pedMult=.4;moveCars(.1);updateActors();assert(activeCars<=Math.round(trafficMax*.4)+3)
// Verify chunk tree LOD/impostor switching, distance pedestrian throttling, and IDM traffic braking.
applyPreset('high');reset();x=-140;z=-7.7;view();updateChunks()
const allChunks=[...worldChunks.values()]
assert(allChunks.some(c=>c.group.visible&&c.lodNear&&c.treeDetail.visible&&!c.treeImp.visible))
assert(allChunks.some(c=>c.group.visible&&!c.lodNear&&!c.treeDetail.visible&&c.treeImp.visible))
const tick0=walkTick;walk(1/60);assert.equal(walkTick,tick0+1)
traffic[0].pos=100;traffic[1].pos=105;traffic[0].speed=10;traffic[1].speed=0;moveCars(1/60)
assert(traffic[0].speed<10&&traffic[0].braking)
console.log('Navigation routing, fast travel, walking mode, cultural stalls, horn, LOD impostors, and IDM traffic passed')
`,env)






