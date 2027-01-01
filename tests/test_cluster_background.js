'use strict';
// Integration through the actual Home toggle, tab handlers and background lifecycle,
// with the renderer and car providers replaced by stand-ins. No car connection.
const assert=require('assert');
const H=require('./harness');
const condition='de.bmw.infrastructure.VehicleCondition';
const settle=async h=>{await h.settle(0);await h.frame();};
async function on(h){
    await h.tab(0);
    h.visible(true);h.focus(true);
    await h.press('cluster-photo-toggle');
    await h.frame();
    await h.press('cluster-photo-toggle');
    await settle(h);
    assert(h.bg.getScreenSession().albumControl.enabled());
    assert(h.album.worker.readStationaryState().stage==='P');
}
(async()=>{
    const headless=H.load({albumTest:true,headless:true});await headless.started;
    assert.strictEqual(headless.album.starts,0);assert.strictEqual(headless.album.cars,0);
    console.log('PASS headless autostart does not create album or extra car reader');
    const h=H.load({albumTest:true});await h.started;
    const a=h.album, session=h.bg.getScreenSession();
    assert.strictEqual(a.cars,1);assert(!session.albumControl.enabled());
    // A stale UI target cannot arm the album once focus or visibility is lost.
    h.visible(false);
    await h.press('cluster-photo-toggle');await h.frame();
    await h.press('cluster-photo-toggle');await settle(h);
    assert.strictEqual(a.starts,0);assert(!session.albumControl.enabled());
    console.log('PASS activation requires the visible confirmed Home control');
    await on(h);
    assert.strictEqual(a.starts,1);
    // The native page and other app transitions are not stop conditions.
    await h.press('home-Lights');await h.tab(2);h.focus(false);h.visible(false);
    await h.settle(550);
    assert(session.albumControl.enabled());assert.strictEqual(a.stops,0);
    assert.strictEqual(a.worker.readStationaryState().stage,'P');
    assert.strictEqual(h.bg.getScreenSession(),session);
    h.visible(true);h.focus(true);await h.tab(0);await h.frame();
    assert(h.last.texts.some(t=>t.s==='Cluster Photo Album: On'));
    await h.press('cluster-photo-toggle');await settle(h);
    assert(!session.albumControl.enabled());assert.strictEqual(a.stops,1);
    console.log('PASS switch tabs, hide centre app, lose focus, return and manually stop');

    for(const [why,stop,restore] of [
        ['shift out of P',()=>{a.stage='D';a.sample(a.car.data());},()=>{a.stage='P';}],
        ['vehicle moves',()=>{a.speed=1;a.sample(a.car.data());},()=>{a.speed=0;}],
        ['panic',()=>h.panic(true),()=>h.panic(false)],
        ['renderer disconnect',()=>a.worker.onStopped('renderer disconnected'),()=>{}],
        ['head unit power off',()=>h.power(false),()=>h.power(true)],
        ['vehicle switching off',()=>h.handlers[condition].VehicleCondition({statusConditionVehicle:12}),
            ()=>h.handlers[condition].VehicleCondition({statusConditionVehicle:7})],
        ['vehicle away',()=>h.handlers[condition].VehicleCondition({statusConditionVehicle:3}),
            ()=>h.handlers[condition].VehicleCondition({statusConditionVehicle:7})],
        ['MainApp shutdown',()=>h.ctx.app.emit('shutdown'),()=>{}],
    ]){
        await on(h);
        h.visible(false);h.focus(false);
        const stops=a.stops, starts=a.starts;
        stop();await settle(h);
        assert(!session.albumControl.enabled(),why);
        assert.strictEqual(a.stops,stops+1,why);
        assert.strictEqual(a.worker.readStationaryState(),null,why);
        restore();await h.settle(300);
        assert.strictEqual(a.starts,starts,'no automatic reactivation');
        console.log('PASS background withdrawal: '+why);
    }
    assert.strictEqual(a.cars,1);
    process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
