'use strict';
const valid=id=>typeof id==='string'&&/^[1-9]\d{0,63}$/.test(id);
function normalize(rows){
 const unique=new Map();
 for(const row of Array.isArray(rows)?rows:[]){
  if(valid(row?.id)&&typeof row.title==='string'&&row.title.trim())unique.set(row.id,{id:row.id,title:row.title.trim().slice(0,200)});
  if(unique.size>=1000)break;
 }
 return [...unique.values()];
}
async function request(service,root,command){
 const account=await service.library.account(root);
 if(service.root()!==root)throw Error('Аккаунт изменился');
 const before=account.data.artistExclusions||[];
 if(command.action==='artist-exclusions')return {items:before};
 const {id,enabled}=command;
 if(typeof enabled!=='boolean'||!valid(id))throw Error('Откройте исполнителя снова.');
 let items=before.filter(item=>item.id!==id);
 if(enabled){
  const profile=service.provider.confirmedArtists?.get(id);
  if(!profile||profile.root!==root)throw Error('Обновите страницу исполнителя.');
  if(items.length>=1000)throw Error('В исключениях уже 1000 исполнителей. Уберите одного в настройках.');
  items=normalize([...items,{id,title:profile.title}]);
 }
 account.data.artistExclusions=items;
 try{await service.library.save(account);}catch(e){account.data.artistExclusions=before;throw e;}
 if(service.root()!==root)throw Error('Аккаунт изменился');
 return {items};
}
module.exports={request,normalize,valid};
