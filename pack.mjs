import fs from 'node:fs'
import jpeg from 'jpeg-js'
import {RGBELoader} from 'three/examples/jsm/loaders/RGBELoader.js'
import {FloatType} from 'three'
const result={},sky=fs.readFileSync('textures/sky.hdr')
let {data,width,height}=new RGBELoader().setDataType(FloatType).parse(sky.buffer.slice(sky.byteOffset,sky.byteOffset+sky.byteLength))
const packed=Buffer.alloc(data.length)
let max=0,at=0
for(let i=0;i<data.length;i++){
 if(i%4===3){packed[i]=255;continue}
 let b=data[i]
 if(b>max){max=b;at=i>>2}
 packed[i]=255*Math.pow(b/(.45+b),1/2.2)
}
console.log('sun uv',at%width/width,1-Math.floor(at/width)/height,max)
for(let [name,file] of Object.entries({sky:null,stone:'sandstone_blocks_05',paving:'concrete_pavement',normal:'concrete_pavement-nor_gl',road:'asphalt_track',grass:'aerial_grass_rock',bark:'bark_willow',leather:'brown_leather',cloth:'denim_fabric'})){
 let img=file?jpeg.decode(fs.readFileSync('textures/'+file+(name==='normal'?'':'-Diffuse')+'.jpg')):{data:packed,width,height}
 let rgb=[0,0,0]
 for(let i=0;i<img.data.length;i+=4)for(let k=0;k<3;k++)rgb[k]+=img.data[i+k]/img.width/img.height
 console.log(name,rgb.map(Math.round))
 const bytes=jpeg.encode(img,name==='normal'?90:83).data
 if(name==='sky')fs.writeFileSync('textures/sky-preview.jpg',bytes)
 result[name]='data:image/jpeg;base64,'+bytes.toString('base64')
}
fs.writeFileSync('materials.js','// CC0 · Poly Haven · See CREDITS.txt\nconst materialImages='+JSON.stringify(result))
