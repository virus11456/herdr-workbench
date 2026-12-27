import test from 'node:test';import assert from 'node:assert/strict';
import {matchText,searchRows,searchTerms,snippet} from './search.mjs';
const rows=list=>list.map(([text,time],index)=>({row:{text},key:'one:'+index,time})),keys=(list,query)=>searchRows(rows(list),query).results.map(item=>item.key);

test('Chinese is found without having to type it word for word',()=>{
 const said=[['幫我整理王先生的報價，下週要用',1],['報價給王先生了嗎？',2],['王先生報價 v2 在這裡',3],['張小姐的報價',4],['王先生明天來',5]];
 assert.deepEqual(keys(said,'王先生報價'),['one:2','one:1','one:0'],'word for word first, then the newest');
 assert.deepEqual(keys(said,'報價 小姐'),['one:3'],'every word has to be there');
 assert.deepEqual(keys(said,'報價'),['one:3','one:2','one:1','one:0']);
 assert.deepEqual(keys([['王先生來過。'+'其他事情'.repeat(40)+'這是報價',1]],'王先生報價'),[],'words far apart are not one phrase');
});
test('letters ignore case and width, and one character is not a search',()=>{
 assert.deepEqual(keys([['Please review the ＡＢＣ Quote',1]],'abc quote'),['one:0']);
 assert.deepEqual(keys([['invoice',1]],'invoce'),[]);
 assert.deepEqual(searchRows(rows([['王先生',1]]),'王').results,[]);assert.deepEqual(searchTerms('  a   b '),['a','b']);
});
test('a result shows one line around the words, and long lists say so',()=>{
 const text='前面有很多很多很多很多很多字，王先生的報價單在這裡，後面也有很多很多字。'.repeat(3),match=matchText(text,['報價單']);
 const parts=snippet(text,match.marks,{length:40});
 assert.equal(parts.find(part=>part.hit).text,'報價單');assert(parts[0].text.startsWith('…'));assert(parts.at(-1).text.endsWith('…'));
 assert(parts.map(part=>part.text).join('').length<=42);
 const many=searchRows(rows(Array.from({length:40},(_,i)=>['報價 '+i,i])),'報價');assert.equal(many.results.length,30);assert.equal(many.more,true);assert.equal(many.results[0].key,'one:39');
});
