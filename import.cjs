const fs=require('fs')
function project(g,k=10){
 return g.map(p=>[Math.round((p.lon-77.22949)*97800*k)/k,Math.round((28.61293-p.lat)*110840*k)/k])
}
const district=[],city=[],ring=[23134098,656933873,656933872,582461171,581989173,680551206,680551212,582461172,680551211,680551207]
for(let {geometry:g,tags:t={},id} of require('./gate.json').elements){
 if(!g||!g.some(p=>Math.abs(p.lon-77.22949)<.012&&Math.abs(p.lat-28.61293)<.010))continue
 const p=project(g),h=t.highway,r=ring.includes(id)
 if(h&&h!=='corridor'&&t.tunnel!=='yes'){
  let w=r?18:t.name==='Kartavya Path'?21:[44176834,24563444,24563438,44176836].includes(id)?16:h==='secondary'?Math.max(8,(+t.lanes||2)*3.6):h==='tertiary'?8:h==='residential'?6:h==='service'?4:h==='pedestrian'?5:2
  district.push(['road',p,w,r?'C-Hexagon':t.name||'',id])
 }else if(t.natural==='water'||t.waterway==='canal')district.push(['water',p])
 else if(t.leisure==='park'||t.leisure==='garden'||t.landuse==='grass'||t.natural==='wood')district.push(['park',p])
 else if(t.building&&p.length>3)district.push(['building',p,Math.min(65,parseFloat(t.height)||Number(t['building:levels'])*3.3||0)])
}
for(let {geometry:g,tags:t={}} of require('./metro.json').elements){
 if(g?.length>1)city.push([t.highway?0:t.waterway?1:t.water?2:t.aeroway?3:4,project(g,1)])
}
fs.writeFileSync('delhi.js','// © OpenStreetMap contributors, ODbL 1.0 | https://www.openstreetmap.org/copyright\nconst district='+JSON.stringify(district)+',city='+JSON.stringify(city)+',ringIds='+JSON.stringify(ring))
console.log(district.length,city.length)
