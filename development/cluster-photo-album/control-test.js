'use strict';
const assert=require('assert');
const {createAlbumControl}=require('../../apps/m230i_cabin/cluster_album_control');
const speed='de.bmw.infotainment.vehicle.Vehicle2',gear='de.bmw.infrastructure.VehicleInformation';
const wait=()=>new Promise(r=>setImmediate(r));
async function scenario(kind){
  let vis=true,focus=true,session=true,sampled,panic,workerOptions,started=0,stopped=0;
  let sp=0,stage='P',demo=false,available=true,reject=false;
  const fake={data:()=>({speed:sp,stage:stage,demo}),subs:{},onSample:f=>{sampled=f;}};
  fake.subs[speed]={sub:{available:true,proxy:{getValue:async()=>{if(reject)throw Error('unavailable');return {speedVehicleCentreOfGravity:sp};}}}};
  fake.subs[gear]={sub:{available:true,proxy:{getValue:async()=>({statusActualStageDrive:stage})}}};
  const ctx={signals:{loadConfig:i=>({fields:i===speed?{statusCarSpeed2:{getter:1}}:{statusGearboxDrive:{getter:1}}})},ui:{isVisible:()=>vis,hasFocus:()=>focus,onVisible:()=>{throw Error('background cannot bind UI visibility');},onFocus:()=>{throw Error('background cannot bind UI focus');}},onPanic:f=>{panic=f;}};
  const c=createAlbumControl(ctx,fake,()=>{}, {sessionActive:()=>session,start:opts=>{
    workerOptions=opts;
    started++;assert(opts.readStationaryState().stage==='P');opts.onReady();
    return{stop:()=>{stopped++;opts.onStopped();}};
  }});
  if(kind==='motion')sp=1;
  if(kind==='neutral')stage='N';
  if(kind==='demo')demo=true;
  if(kind==='lost provider')fake.subs[gear].sub.available=false;
  if(kind==='getter failed')reject=true;
  if(kind==='hidden')vis=false;
  if(kind==='session off')session=false;
  c.toggle(vis&&focus);await wait();await wait();
  if(kind==='getter failed')await new Promise(r=>setTimeout(r,3300));
  if(['motion','neutral','demo','lost provider','getter failed','hidden','session off'].includes(kind)){
    assert.strictEqual(started,0);assert(!c.enabled());
  }else{
    assert.strictEqual(started,1);assert(c.enabled());
    if(kind==='manual off')c.toggle();
    if(kind==='leaves Park'){stage='D';sampled(fake.data());}
    if(kind==='screen hidden'||kind==='popup'||kind==='background leaves Park'||kind==='background panic'||kind==='background session loss'){
      vis=false;focus=false;
      await new Promise(r=>setTimeout(r,350));
      assert(c.enabled());assert.strictEqual(stopped,0);
      assert.strictEqual(workerOptions.readStationaryState().stage,'P');
      if(kind==='background leaves Park'){stage='D';sampled(fake.data());}
      else if(kind==='background panic')panic(true);
      else if(kind==='background session loss'){session=false;assert.strictEqual(workerOptions.readStationaryState(),null);await new Promise(r=>setTimeout(r,350));}
      else c.toggle(true);
    }
    if(kind==='panic')panic(true);
    assert.strictEqual(stopped,1);assert(!c.enabled());
  }
  console.log('PASS '+kind);
}
(async()=>{for(const k of ['motion','neutral','demo','lost provider','getter failed','hidden','session off','manual off','leaves Park','screen hidden','popup','panic','background leaves Park','background panic','background session loss'])await scenario(k);})().catch(e=>{console.error(e);process.exitCode=1;});
