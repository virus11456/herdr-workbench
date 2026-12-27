// Finds what was said, in every conversation of every project. Chinese has no
// spaces, so 「王先生報價」 should also find 「王先生的報價」: when a phrase is not
// there word for word, most of its neighbouring pairs of characters must be.
const normal=text=>String(text??'').normalize('NFC').replace(/\s+/g,' ').trim();
// Same length as the text, so a place in one is the same place in the other.
const small=text=>{const low=text.toLowerCase();return low.length===text.length?low:text.replace(/./gsu,char=>char.toLowerCase().length===char.length?char.toLowerCase():char);};
const plain=text=>small(text.replace(/[！-～]/g,char=>String.fromCharCode(char.charCodeAt(0)-0xFEE0)));
const kept=new WeakMap();
const readable=row=>{let text=kept.get(row);if(text===undefined)kept.set(row,text=normal(row.text));return text;};
const NEAR=40;
export function searchTerms(query){return plain(normal(query)).split(' ').filter(Boolean).slice(0,8);}
// Where the term is, as [start,end] pairs, or null.
function locate(hay,term){
 const at=hay.indexOf(term);if(at>=0)return{exact:true,marks:[[at,at+term.length]]};
 if(term.length<3||term.length>24||!/^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{N}]+$/u.test(term))return null;
 const pairs=[];for(let i=0;i<term.length-1;i++)pairs.push(term.slice(i,i+2));
 // The pairs have to stand close together, or any long text would match.
 let best=null;const first=new Set(pairs);
 for(const pair of first)for(let from=hay.indexOf(pair);from>=0;from=hay.indexOf(pair,from+1)){
  const part=hay.slice(from,from+term.length+NEAR),marks=[];
  for(const other of first){const spot=part.indexOf(other);if(spot>=0)marks.push([from+spot,from+spot+2]);}
  if(!best||marks.length>best.length)best=marks;
  if(best.length===first.size)break;
 }
 return best&&best.length>=Math.max(2,Math.ceil(first.size*.7))?{exact:false,marks:best}:null;
}
export function matchText(text,terms){
 const hay=plain(text),found=terms.map(term=>locate(hay,term));
 if(!terms.length||found.some(item=>!item))return null;
 const marks=[];for(const [start,end]of found.flatMap(item=>item.marks).sort((a,b)=>a[0]-b[0])){const last=marks.at(-1);if(last&&start<=last[1])last[1]=Math.max(last[1],end);else marks.push([start,end]);}
 return{exact:found.every(item=>item.exact),marks};
}
// One line around the first match, in pieces so the page can mark the words.
export function snippet(text,marks,{before=14,length=70}={}){
 const start=Math.max(0,marks[0][0]-before),end=Math.min(text.length,start+length),parts=[];let at=start;
 const add=(from,to,hit)=>{if(to>from)parts.push(hit?{text:text.slice(from,to),hit:true}:{text:text.slice(from,to)});};
 for(const [from,to]of marks){if(from>=end)break;add(at,from);add(from,Math.min(to,end),true);at=Math.min(to,end);}
 add(at,end);if(start>0)parts[0].text='…'+parts[0].text;if(end<text.length)parts.at(-1).text+='…';return parts;
}
// rows: [{row,...anything}]. Word-for-word matches come first, then the newest.
export function searchRows(rows,query,limit=30){
 const terms=searchTerms(query);if(terms.join('').length<2)return{results:[],more:false};
 const found=[];
 for(const item of rows){const text=readable(item.row),match=text&&matchText(text,terms);if(match)found.push({...item,exact:match.exact,text,marks:match.marks});}
 found.sort((a,b)=>b.exact-a.exact||b.time-a.time);
 return{results:found.slice(0,limit).map(({text,marks,row,exact,...item})=>({...item,row,snippet:snippet(text,marks)})),more:found.length>limit};
}
