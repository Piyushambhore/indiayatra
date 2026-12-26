const fs=require('fs'),read=n=>fs.readFileSync(n+'.txt','utf8').replace(/^\uFEFF/,'')
let lines=read('prototype').split(/\r?\n/)
let chunk=(a,b)=>lines.slice(a-1,b).join('\n')+'\n'
let app=chunk(1,78).replace('world.add(panel)','gate.add(panel)').replace('cyl(0x748643','cyl(0x748643')+read('landscape')+chunk(128,150)+read('motor')+chunk(225,257)+read('flight')+chunk(272,295)
app=app.slice(0,app.indexOf(' let blocked='))+`
 let blocked=!allowed(nx,nz)
 let hit=grace<=0&&started&&traffic.some(v=>hypot(nx-v.car.position.x,nz-v.car.position.z)<(v.auto?1.7:2.1))
`+chunk(305,341)+`
 ctx.drawImage(ground.canvas,-1024,-1024,2048,2048)
`+chunk(347,366)+`
 $('area').textContent=street(x,z).name||(hypot(x,z)<180?'India Gate':'New Delhi')
`+chunk(368,433)
app=app.replace('x=-2.6;z=67;yaw=speed=lean=crash=0','x=-140;z=-7.7;yaw=pi/2+pathAngle;speed=lean=crash=0')
.replace('if(grace<=0&&Math.min(abs(x-160*Math.round(x/160)),abs(z-160*Math.round(z/160)))<5)','if(grace<=0&&allowed(x,z))')
.replace('full?.83:1.23','full?.356:1.14')
.replace('20px Arial','34px Arial').replace('X,Z+36','X,Z+56').replace('X,Z+36','X,Z+56')
.replace("paused=true;keys.clear()","paused=true;keys.clear();$('replay').hidden=map")
.replace('if(e.repeat)return','if(e.repeat)return\n if(intro<duration){skip();return}')
.replace('let last=performance.now()', 'let last=performance.now()')
.replace('while(dt>0)',`if(intro<duration){
   intro+=dt
   moveCars(dt);view()
   if(intro>=duration)skip()
   else fly()
   projection();renderer.render(scene,camera);requestAnimationFrame(frame);return
  }
  while(dt>0)`)
.replace('view();hud();','view();projection();hud();')
.replace('x=nx;z=nz','x=nx;z=nz;for(let wheel of wheels)wheel.rotation.x-=speed*dt/.342')
.replace('for(let i=0;i<2300;i++){','const pixels=ground.getImageData(0,0,4096,4096).data\nfor(let i=0;i<2300;i++){')
.replace(/const pixel=ground.getImageData.*\s+if\(pixel\[2\]<120\)/,'const index=Math.floor(2048+a*2)+4096*Math.floor(2048+b*2)\n if(pixels[4*index+2]<120)')
.replace('const pixels=', 'let pixels=').replace('for(let [kind,p,h]','pixels=null\nfor(let [kind,p,h]')
fs.writeFileSync('app.js',app)

