// Member portraits: one coloured, woolly creature per member, always the same
// for the same member. Attributes only, so the strict style policy still holds.
const NS='http://www.w3.org/2000/svg';
export const blobColors=['#4f8df7','#f2994a','#3fb68b','#b57bee','#ef6a7a','#e0b43b','#35b3c9','#8fa65a','#e57fb4','#8b93a7'];
const hash=text=>{let h=2166136261;for(const ch of String(text)){h^=ch.codePointAt(0);h=Math.imul(h,16777619);}return h>>>0;};
// Members of one project get different colours for as long as there are enough.
export function blobLooks(ids){
 const taken=new Set(),looks=new Map();
 for(const id of ids){
  const seed=hash(id);let color=seed%blobColors.length;
  if(taken.size<blobColors.length)while(taken.has(color))color=(color+1)%blobColors.length;
  taken.add(color);looks.set(id,{color:blobColors[color],bumps:7+(seed>>>4)%4,tilt:((seed>>>8)%5-2)*4,ears:(seed>>>12)%3,eyes:(seed>>>16)%3});
 }
 return looks;
}
export function bodyPath(bumps,radius=22,depth=5){
 const point=(i,r)=>{const angle=i*Math.PI/bumps-Math.PI/2;return [32+Math.cos(angle)*r,34+Math.sin(angle)*r].map(n=>n.toFixed(1)).join(' ');};
 let path='M'+point(-1,radius);
 for(let i=0;i<bumps;i++)path+='Q'+point(i*2,radius+depth*2)+' '+point(i*2+1,radius);
 return path+'Z';
}
export function createBlob(document,look){
 const make=(tag,attributes)=>{const node=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,String(value));return node;};
 const svg=make('svg',{viewBox:'0 0 64 64','aria-hidden':'true',class:'blob'}),body=make('g',{fill:look.color,transform:`rotate(${look.tilt} 32 34)`});
 const ear=look.ears===0?{rx:5,ry:9,spread:18,y:16,turn:34}:look.ears===1?{rx:8,ry:5,spread:25,y:22,turn:18}:{rx:4.5,ry:7,spread:14,y:11,turn:16};
 for(const side of [-1,1]){const x=32+side*ear.spread;body.append(make('ellipse',{cx:x,cy:ear.y,rx:ear.rx,ry:ear.ry,transform:`rotate(${side*ear.turn} ${x} ${ear.y})`}));}
 body.append(make('path',{d:bodyPath(look.bumps)}));
 const eyes=make('g',{fill:'#101114',class:'blob-eyes'}),shape=[{rx:2.7,ry:5,turn:14,gap:7},{rx:2.7,ry:4.2,turn:-12,gap:8},{rx:3.2,ry:3.8,turn:0,gap:7.5}][look.eyes];
 for(const side of [-1,1]){const x=32+side*shape.gap;eyes.append(make('ellipse',{cx:x,cy:33,rx:shape.rx,ry:shape.ry,transform:`rotate(${side*shape.turn} ${x} 33)`}));}
 body.append(eyes);svg.append(body);return svg;
}
