'use strict';
const assert=require('assert'),net=require('net'),EventEmitter=require('events'),path=require('path');
const Canvas=require('../../kit/runtime/canvas').Canvas;
const {telemetry,boostPSI,kwOf,torqueOf,rpmOf}=require('../../apps/m230i_cabin/cluster_performance_data');
const {makeView,ROOM,TILES}=require('../../apps/m230i_cabin/cluster_performance_view');
const {startWidget,createPerformanceControl,verifyPark,TARGET}=require('../../apps/m230i_cabin/cluster_performance');
const {SPEED,GEAR}=require('../../apps/m230i_cabin/cluster_park_signals');
const client=process.env.CLUSTER_CLIENT;
assert(client,'CLUSTER_CLIENT required');
// Exterior of the gauge shapes must stay transparent; the factory ID8
// environment/drive-mode background owns these pixels, not the app.
const over=makeView(Canvas).whole({boost:18.2,hp:326,source:'EST. CRANK'});
const alpha=(x,y)=>over.d[(y*ROOM.w+x)*4+3];
let clear=0;for(let i=3;i<over.d.length;i+=4)if(over.d[i]===0)clear++;
assert(clear/(ROOM.w*ROOM.h)>0.8);
for(const [x,y] of [[0,0],[539,0],[0,379],[539,379],[270,180],[270,190],[270,340]])assert.equal(alpha(x,y),0);
console.log('PASS native background preserved: 85% of the sample render completely transparent, including corners and gap');
const all={fes:true,cds:true,vehicle:true};
let t=1000;const tel=telemetry(()=>t),h=tel.handlers;
assert.equal(boostPSI(180,'PSI'),18);
assert(Math.abs(boostPSI(125,'BAR')-18.12975)<0.001);
assert.equal(boostPSI(125,'KPA'),boostPSI(125,'BAR'));
for(const v of [null,-1,255,65535,1.2])assert.equal(boostPSI(v,'PSI'),null);
assert.equal(boostPSI(100,'other'),null);assert.equal(kwOf(4095),null);assert.equal(rpmOf(65535),null);assert.equal(torqueOf(-1),null);
h.boost({displayBoostPressure:0});assert.equal(tel.snapshot(all).boost,null);
h.units({unitOfMeasurementAirPressure:'PSI'});h.boost({displayBoostPressure:0});assert.equal(tel.snapshot(all).boost,null);
h.boost({displayBoostPressure:182});assert.equal(tel.snapshot(all).boost,18.2);
assert.equal(tel.snapshot({fes:false,vehicle:true,cds:true}).boost,null);
assert.equal(tel.snapshot({fes:true,vehicle:false,cds:true}).boost,null);
h.rpm({actualValueRPMEngineCrankshaft:24000});h.torque({actualValueTorqueCrankshaft:2847});
let d=tel.snapshot(all);assert.equal(d.source,'EST. CRANK');assert(Math.abs(d.hp-337.06)<0.2);
h.power({displaySportPowerPowertrain:2290});d=tel.snapshot(all);assert.equal(d.source,'BMW DISPLAY');assert(Math.abs(d.hp-325.868)<0.01);
t+=3001;d=tel.snapshot(all);assert.equal(d.hp,null);assert.equal(d.boost,null);
h.units({unitOfMeasurementAirPressure:'BAR'});h.boost({displayBoostPressure:155});assert.equal(tel.snapshot(all).boost,null);
h.boost({displayBoostPressure:170});assert(tel.snapshot(all).boost>24);
h.boost({displayBoostPressure:255});assert.equal(tel.snapshot(all).boost,null);
tel.reset();assert.equal(tel.snapshot(all).hp,null);
console.log('PASS native conversions, placeholder, unknown units, provider loss, fresh engine estimate, native HP and expiry');

function packet(obj){const body=Buffer.from(JSON.stringify(obj)),b=Buffer.alloc(body.length+5);b.writeUInt32LE(body.length+1,0);b[4]=74;body.copy(b,5);return b;}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const orig=net.connect;
async function renderer(backend,targets){
    let transport,msg=[],frames=[],ready=false,ended=null,active=true,now={boost:18.2,hp:326,source:'EST. CRANK',boostStatus:'FES'};
    class Transport extends EventEmitter{
        write(buf){
            if(buf[4]===74){const m=JSON.parse(buf.slice(5));msg.push(m);if(m.op==='hello')setImmediate(()=>this.emit('data',packet({ev:'hello',proto:1,backend,targets})));}
            else if(buf[4]===70)frames.push(Buffer.from(buf));
            return true;
        }
        destroy(){setImmediate(()=>this.emit('close'));}
    }
    net.connect=()=>{transport=new Transport();setImmediate(()=>transport.emit('connect'));return transport;};
    const w=startWidget({Canvas,client,socket:'/tmp/cluster-performance-test.sock',active:()=>active,read:()=>now,onReady:()=>ready=true,onStopped:r=>ended=r});
    await wait(80);
    if(backend!=='id8'||!targets.includes(TARGET+':2240x896')){
        assert(!ready);assert(ended.includes('target missing'));assert(!msg.some(x=>x.op==='layer'));assert.equal(frames.length,0);return;
    }
    assert(ready);let layer=msg.find(x=>x.op==='layer');assert(layer);
    assert.equal(layer.target,TARGET);assert.equal(layer.exclusive,false);assert.equal(layer.contend,false);assert.equal(layer.remember,false);
    assert.equal(frames.length,1);assert.equal(frames[0].readUInt16LE(17),0);assert.equal(frames[0].length-19,ROOM.w*ROOM.h*4);
    const ref=layer.ref;
    // waiting means no live frame writes.
    await wait(550);assert.equal(frames.length,1);
    transport.emit('data',packet({ev:'layer',ref,state:'shown'}));await wait(70);
    assert.equal(frames.length,2);assert.equal(frames[1].readUInt16LE(17),2);
    const v=makeView(Canvas);assert(frames[1].slice(35).equals(Buffer.concat(v.tiles(now))));
    now={boost:19.5,hp:342,source:'BMW DISPLAY',boostStatus:'FES'};
    await wait(550);assert.equal(frames.length,3);assert(frames[2].slice(35).equals(Buffer.concat(v.tiles(now))));
    // loss of source clears values; no stale or guessed display.
    now={boost:null,hp:null,source:null,boostStatus:'NO DATA'};
    await wait(550);assert.equal(frames.length,4);assert(frames[3].slice(35).equals(Buffer.concat(v.tiles(now))));
    transport.emit('data',packet({ev:'layer',ref,state:'waiting'}));
    now={boost:20,hp:340,source:'BMW DISPLAY',boostStatus:'FES'};
    const hidden=frames.length;await wait(550);assert.equal(frames.length,hidden);
    transport.emit('data',packet({ev:'layer',ref,state:'shown'}));await wait(60);assert.equal(frames.length,hidden+1);
    active=false;await wait(550);assert(ended&&msg.some(x=>x.op==='drop'));w.stop();
}

async function parkEvidence(){
    const now=()=>5000;
    let speed=0,gear='P',evidenceAt=5000,getter=true,demo=false;
    const speedProxy={getValue:async()=>({speedVehicleCentreOfGravity:speed})};
    const gearProxy={getValue:async()=>({statusGearSelectionDrive:gear})};
    const subs={};
    subs[SPEED]={sub:{available:true,proxy:speedProxy}};
    subs[GEAR]={sub:{available:true,proxy:gearProxy}};
    const ctx={signals:{loadConfig:i=>({fields:i===SPEED?{statusCarSpeed2:{getter:1}}:{DataPowerTrain2:{getter:getter}}})}};
    const car={subs,data:()=>({speed,stage:gear,demo}),parkEvidence:f=>f==='DataPowerTrain2'?{at:evidenceAt,value:gear==='P'?'P':null}:null};
    assert(await verifyPark(ctx,car,now));getter=false;assert(await verifyPark(ctx,car,now));
    evidenceAt=3000;assert(!await verifyPark(ctx,car,now));evidenceAt=5000;
    gear='D';assert(!await verifyPark(ctx,car,now));gear='P';speed=1;assert(!await verifyPark(ctx,car,now));speed=0;
    demo=true;assert(!await verifyPark(ctx,car,now));demo=false;
    subs[GEAR].sub.available=false;assert(!await verifyPark(ctx,car,now));
    console.log('PASS raw Park and speed getter/notifier activation; stale, drive, motion, demo, lost provider rejected');
}

async function lifecycle(){
    let active=true,panic,started=0,stops=0,visible=true,park=true,demo=false;
    const fake={data:()=>({demo})};
    const ctx={settings:{get:()=> 'off'},onPanic:f=>{panic=f;}};
    const c=createPerformanceControl(ctx,fake,{sessionActive:()=>active,changed(){},snapshot:()=>({}),verifyPark:()=>park,start:o=>{started++;o.onReady();return {stop:()=>{stops++;o.onStopped('Off');}};}});
    assert(!c.enabled());await c.toggle(false);assert.equal(started,0);
    park=false;await c.toggle(true);assert.equal(started,0);
    park=true;await c.toggle(true);assert(c.enabled());assert.equal(started,1);
    // User switches app, not a new activation or automatic focus.
    visible=false;assert(c.enabled());
    panic(true);assert(!c.enabled());assert.equal(stops,1);panic(false);assert.equal(started,1);
    await c.toggle(true);assert(c.enabled());c.stop();assert.equal(stops,2);
    active=false;await c.toggle(true);assert.equal(started,2);
    console.log('PASS explicit Park activation, session off, panic, and no automatic reactivation');
}
(async()=>{
    await renderer('id7','panel:1920x720');await renderer('id8','widget:2240x896');
    await renderer('id8',TARGET+':2240x896,map:874x749');
    console.log('PASS dedicated target only, native client protocol, exact partial frames, hidden idle, missing data, shutdown');
    await lifecycle();await parkEvidence();
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>net.connect=orig);
