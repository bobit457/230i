'use strict';
const assert=require('assert');
const path=require('path');
const {withParkEvidence,SPEED,GEAR,parse}=require('../../apps/m230i_cabin/cluster_park_signals');
const {createAlbumControl}=require('../../apps/m230i_cabin/cluster_album_control');
const Car=withParkEvidence(require(path.join(process.env.KIT_RUNTIME,'car.js')));
const tick=()=>new Promise(r=>setImmediate(r));
async function run(kind){
    const callbacks={}, sources={}, logs=[];
    let stage='P',speed=0,visible=true,started=0,stopped=0;
    const cfg={};
    cfg[SPEED]={fields:{statusCarSpeed2:{getter:{id:1}}}};
    cfg[GEAR]={fields:{statusGearboxDrive:{notifier:1},DataPowerTrain2:kind==='getter'?{getter:{id:2},notifier:1}:{notifier:1}}};
    const ctx={log:{info(){},warn:x=>logs.push(x)},spec:{config:{}},dataDir:'/tmp',
        settings:{get:()=> 'off'},ui:{isVisible:()=>visible,hasFocus:()=>true},
        signals:{loadConfig:i=>cfg[i],watch:async(i,inst,h)=>{
            callbacks[i]=h;
            const sub={available:true,proxy:{getValue:async field=>{
                assert(cfg[i].fields[field].getter,'missing getter must never be called');
                if(field==='statusCarSpeed2')return {speedVehicleCentreOfGravity:speed};
                return {statusGearSelectionDrive:stage};
            }}};
            sources[i]=sub;return sub;
        }}};
    const car=new Car(ctx,['speed','gear']);
    await tick();await tick();
    callbacks[SPEED].statusCarSpeed2({speedVehicleCentreOfGravity:speed});
    callbacks[GEAR].DataPowerTrain2({statusGearSelectionDrive:kind==='neutral'?'N':kind==='numeric'?3:'P'});
    if(kind==='expired'){
        car._parkEvidence.DataPowerTrain2.at-=3000;
    }
    if(kind==='provider lost')sources[GEAR].available=false;
    if(kind==='motion'){speed=1;callbacks[SPEED].statusCarSpeed2({speedVehicleCentreOfGravity:speed});}
    if(kind==='demo')car.demoActive=true;
    const c=createAlbumControl(ctx,car,()=>{},{
        now:Date.now,sessionActive:()=>true,
        start:o=>{started++;assert.strictEqual(o.readStationaryState().stage,'P');
            o.onReady();return {stop:()=>{stopped++;o.onStopped();}};}
    });
    c.toggle(true);await tick();await tick();
    if(['expired','neutral','provider lost','motion','demo'].includes(kind)){
        assert.strictEqual(started,0);
        c.stop();
    }else{
        assert.strictEqual(started,1);
        assert(c.enabled());
        visible=false; // the same raw-signal and freshness guards run while iDrive shows another app
        if(kind==='leaves Park')callbacks[GEAR].DataPowerTrain2({statusGearSelectionDrive:'D'});
        else if(kind==='unknown')callbacks[GEAR].DataPowerTrain2({statusGearSelectionDrive:'NP'});
        else if(kind==='speed rises')callbacks[SPEED].statusCarSpeed2({speedVehicleCentreOfGravity:1});
        else if(kind==='stale while active'){car._parkEvidence.DataPowerTrain2.at-=3000;await new Promise(r=>setTimeout(r,350));}
        else if(kind==='lost while active'){sources[GEAR].available=false;await new Promise(r=>setTimeout(r,350));}
        else c.stop();
        assert(!c.enabled());assert.strictEqual(stopped,1);
    }
    console.log('PASS '+kind);
}
(async()=>{
    assert.strictEqual(parse('DataPowerTrain2',{statusGearSelectionDrive:3}),'P');
    assert.strictEqual(parse('DataPowerTrain2',{statusGearSelectionDrive:1}),null);
    assert.strictEqual(parse('DataPowerTrain2',{statusGearSelectionDrive:'NP'}),null);
    assert.strictEqual(parse('statusGearboxDrive',{statusActualStageDrive:1}),'P');
    for(const k of ['notifier','numeric','getter','expired','neutral','provider lost','motion','demo','leaves Park','unknown','speed rises','stale while active','lost while active'])await run(k);
    process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
