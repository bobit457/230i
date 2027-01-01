'use strict';
const assert=require('assert'), fs=require('fs'), net=require('net'), path=require('path'), os=require('os'), EventEmitter=require('events');
const {startClusterAlbum,frames:readFrames,stationary}=require('../../apps/m230i_cabin/cluster_album');
const {ROOM}=require('../../apps/m230i_cabin/cluster_photo_widget');
const client=process.env.CLUSTER_CLIENT;
if(!client) throw new Error('CLUSTER_CLIENT required');
const provider=readFrames();
const expected=Array.from({length:provider.length},(_,i)=>provider.frame(i));
assert.strictEqual(expected.length,11);
assert.strictEqual(new Set(expected.map(f=>require('crypto').createHash('sha256').update(f).digest('hex'))).size,11);
assert(expected.every(f=>f.length===ROOM.w*ROOM.h*4));
function json(obj){const body=Buffer.from(JSON.stringify(obj)),buf=Buffer.alloc(body.length+5);buf.writeUInt32LE(body.length+1);buf[4]=74;body.copy(buf,5);return buf;}
let frames=[],msgs=[],parked=true,now=0,callback=null,app;
const clock={now:()=>now,setInterval:fn=>{callback=fn;return 1;},clearInterval:()=>{callback=null;}};
const original=net.connect;
class Transport extends EventEmitter {
    write(buf){
        if(buf[4]===74){const m=JSON.parse(buf.slice(5));msgs.push(m);if(m.op==='hello')setImmediate(()=>this.emit('data',json({ev:'hello',proto:1,backend:'id8',targets:'map:874x749,m230iphoto:2240x896',repeat:1}))); }
        else if(buf[4]===70)frames.push(Buffer.from(buf.slice(19)));
        return true;
    }
    destroy(){setImmediate(()=>this.emit('close'));}
}
net.connect=()=>{const t=new Transport();setImmediate(()=>t.emit('connect'));return t;};
function tick(ms){now+=ms;if(callback)callback();}
const wait=()=>new Promise(r=>setTimeout(r,30));
(async()=>{
    assert(!stationary({available:true,demo:false,stage:'N',speed:0,speedAt:0,stageAt:0},0));
    assert(!stationary({available:true,demo:true,stage:'P',speed:0,speedAt:0,stageAt:0},0));
    assert(!stationary({available:true,demo:false,stage:'P',speed:0,speedAt:0,stageAt:0},1501));
    assert(!stationary({available:true,demo:false,stage:'P',speed:1,speedAt:0,stageAt:0},0));
    assert(!stationary({available:false,demo:false,stage:'P',speed:0,speedAt:0,stageAt:0},0));
    console.log('PASS wrong selector, demo, stale state, movement and unavailable provider fail closed');
    const options={client,socket:'/tmp/bo-prepared-album-test.sock',clock,readStationaryState:()=>({available:true,demo:false,stage:parked?'P':'D',speed:0,speedAt:now,stageAt:now})};
    app=startClusterAlbum(options);await wait();
    assert.strictEqual(frames.length,1);
    assert(frames[0].equals(expected[0]));
    for(let i=1;i<=expected.length;i++){
        tick(14999);assert.strictEqual(frames.length,i);
        tick(1);assert.strictEqual(frames.length,i+1);
        assert(frames[i].equals(expected[i%expected.length]));
    }
    assert.strictEqual(msgs.filter(m=>m.op==='layer').length,1);
    assert.strictEqual(msgs.find(m=>m.op==='layer').target,'m230iphoto');
    console.log('PASS all eleven BMW images transmitted in order, byte-exact; loop after 165 seconds');
    parked=false;tick(250);assert.strictEqual(callback,null);
    assert(msgs.some(m=>m.op==='drop'));
    tick(15000);assert.strictEqual(frames.length,expected.length+1);
    console.log('PASS stationary state lost: stops and drops dedicated layer');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>{if(app)app.stop();net.connect=original;});
