'use strict';
const assert=require('assert');
const {createAlbumControl}=require('../../apps/m230i_cabin/cluster_album_control');
const speed='de.bmw.infotainment.vehicle.Vehicle2',gear='de.bmw.infrastructure.VehicleInformation';
const wait=()=>new Promise(r=>setImmediate(r));
async function scenario(kind){
  let vis=true,focus=true,seen,focused,sampled,panic,started=0,stopped=0;
  let sp=0,stage='P',demo=false,available=true,reject=false;
  const fake={data:()=>({speed:sp,stage:stage,demo}),subs:{},onSample:f=>{sampled=f;}};
  fake.subs[speed]={sub:{available:true,proxy:{getValue:async()=>{if(reject)throw Error('unavailable');return {speedVehicleCentreOfGravity:sp};}}}};
  fake.subs[gear]={sub:{available:true,proxy:{getValue:async()=>({statusActualStageDrive:stage})}}};
  const ctx={signals:{loadConfig:i=>({fields:i===speed?{statusCarSpeed2:{getter:1}}:{statusGearboxDrive:{getter:1}}})},ui:{isVisible:()=>vis,hasFocus:()=>focus,onVisible:f=>{seen=f;},onFocus:f=>{focused=f;}},onPanic:f=>{panic=f;}};
  const c=createAlbumControl(ctx,fake,()=>{}, {start:opts=>{
    started++;assert(opts.readStationaryState().stage==='P');opts.onReady();
    return{stop:()=>{stopped++;opts.onStopped();}};
  }});
  if(kind==='motion')sp=1;
  if(kind==='neutral')stage='N';
  if(kind==='demo')demo=true;
  if(kind==='lost provider')fake.subs[gear].sub.available=false;
  if(kind==='getter failed')reject=true;
  if(kind==='hidden')vis=false;
  c.toggle();await wait();await wait();
  if(kind==='getter failed')await new Promise(r=>setTimeout(r,3300));
  if(['motion','neutral','demo','lost provider','getter failed','hidden'].includes(kind)){
    assert.strictEqual(started,0);assert(!c.enabled());
  }else{
    assert.strictEqual(started,1);assert(c.enabled());
    if(kind==='manual off')c.toggle();
    if(kind==='leaves Park'){stage='D';sampled(fake.data());}
    if(kind==='screen hidden'){vis=false;seen('MAIN',false);}
    if(kind==='popup'){focus=false;focused('MAIN',false);}
    if(kind==='panic')panic(true);
    assert.strictEqual(stopped,1);assert(!c.enabled());
  }
  console.log('PASS '+kind);
}
(async()=>{for(const k of ['motion','neutral','demo','lost provider','getter failed','hidden','manual off','leaves Park','screen hidden','popup','panic'])await scenario(k);})().catch(e=>{console.error(e);process.exitCode=1;});
