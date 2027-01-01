'use strict';
const assert = require('assert'), net = require('net'), EventEmitter = require('events');
const {startClusterAlbum} = require('../../apps/m230i_cabin/cluster_album');
const client = process.env.CLUSTER_CLIENT;
if (!client) throw new Error('CLUSTER_CLIENT required');
const config='/var/opt/m230i-photo-widget/current/cluster-render.d/m230iphoto.conf';
function packet(obj) {
    const body=Buffer.from(JSON.stringify(obj)), b=Buffer.alloc(body.length+5);
    b.writeUInt32LE(body.length+1); b[4]=74; body.copy(b,5); return b;
}
const original=net.connect;
async function scenario(status, cancel) {
    const messages=[], reports=[];
    let stopped, ready=false, pixels=0;
    class Transport extends EventEmitter {
        write(buf) {
            if (buf[4]===74) {
                const m=JSON.parse(buf.slice(5)); messages.push(m.op);
                if (m.op==='hello') setImmediate(()=>this.emit('data',packet({ev:'hello',proto:1,backend:'id8',targets:'map:874x749,turnview:2240x896'})));
                if (m.op==='status'&&status!==null) setTimeout(()=>this.emit('data',packet({ev:'status',text:status})),20);
            } else pixels++;
            return true;
        }
        destroy() { setImmediate(()=>this.emit('close')); }
    }
    net.connect=()=>{const t=new Transport();setImmediate(()=>t.emit('connect'));return t;};
    const app=startClusterAlbum({client,socket:'/tmp/diag-test.sock',
        readStationaryState:()=>({available:true,demo:false,stage:'P',speed:0,speedAt:Date.now(),stageAt:Date.now()}),
        onDiagnostic:x=>reports.push(x),onStopped:x=>stopped=x,onReady:()=>ready=true});
    if(cancel) setTimeout(()=>app.stop(),5);
    await new Promise(r=>setTimeout(r, status===null&&!cancel?700:90));
    app.stop();
    assert(!ready);assert.strictEqual(pixels,0);assert.deepStrictEqual(messages,['hello','status']);
    assert(reports.some(x=>x.includes('backend=id8 targets=map:874x749,turnview:2240x896')));
    assert(reports.some(x=>x.startsWith('photo config: ')));
    assert(reports.some(x=>x.startsWith('photo preview: ')));
    if(!cancel) assert.strictEqual(stopped,'dedicated ID8 target missing');
    assert(!reports.join(' ').includes('unrelated-private-text'));
    return reports;
}
(async()=>{
    const skipped=await scenario('drop-in skipped '+config+': not owned by uid 0\nclient unrelated-private-text',false);
    assert(skipped.some(x=>x==='skipped photo registration: not owned by uid 0'));
    const loaded=await scenario('drop-in loaded '+config,false);
    assert(loaded.includes('loaded photo registration'));
    const absent=await scenario('drop-in loaded /var/opt/other/conf',false);
    assert(absent.includes('photo registration not listed in renderer status'));
    const timeout=await scenario(null,false);
    assert(timeout.includes('renderer status response timed out'));
    const cancelled=await scenario('drop-in loaded '+config,true);
    assert(!cancelled.includes('loaded photo registration'));
    console.log('PASS 5 diagnostic-only scenarios: skipped, loaded, absent, timeout, cancellation; no layers or pixel traffic; unrelated status excluded.');
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>net.connect=original);
