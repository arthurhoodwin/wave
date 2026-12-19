'use strict';
((root)=>{
 function excludes(track,ids){
  if(!ids?.size)return false;
  const matches=route=>{
   const id=typeof route==='string'&&route.match(/^https:\/\/vk\.ru\/artist\/([1-9]\d{0,63})$/)?.[1];
   return !!id&&ids.has(id);
  };
  return matches(track?.artistRoute)||track?.artists?.some(a=>matches(a?.route))===true;
 }
 if(typeof module==='object')module.exports={excludes};
 else root.WaveArtistRules={excludes};
})(globalThis);
