'use strict';
// Host-only test: actual UI/background/control, simulated car/renderer.
const assert=require('assert');
const H=require('./harness');
const FES='de.bmw.infotainment.drivingexcitement.FES';
const CDS='de.bmw.infotainment.vehicle.CDS';
const VEH='de.bmw.infotainment.vehicle.Vehicle';
const CONDITION='de.bmw.infrastructure.VehicleCondition';
async function test(){
    const h=H.load({albumTest:true,performanceTest:true});
    await h.started;
    assert(h.rows.some(row=>row.label==='Cluster Performance'));
    const s=h.bg.getScreenSession(),c=s.performanceControl,g=h.gauge,a=h.album;
    function engine(boost,kw){
        h.handlers[VEH].statusNewCurrentUnitsStatusExt({unitOfMeasurementAirPressure:'PSI'});
        h.handlers[CDS].statusEngineSpeed2({actualValueRPMEngineCrankshaft:16000});
        h.handlers[FES].statusSwitchDriveDynamicSport2({displayBoostPressure:boost});
        h.handlers[FES].displaySportPowertrain({displaySportPowerPowertrain:2047+kw});
    }
    h.handlers[CONDITION].VehicleCondition({statusConditionVehicle:7});
    await c.toggle(true);assert(c.enabled());assert.equal(g.starts,1);
    engine(0,0); engine(180,225);
    assert.equal(g.worker.read().boost,18);
    assert(Math.abs(g.worker.read().hp-301.7295)<0.001);
    // Activate photo album at the same time to verify separate safety behavior.
    await s.albumControl.toggle(true);assert(s.albumControl.enabled());
    h.visible(false);h.focus(false);await h.tab(2);
    a.stage='D';a.speed=35;a.sample(a.car.data());
    assert(!s.albumControl.enabled());assert(c.enabled());assert(g.worker.active());
    engine(192,240);
    assert(Math.abs(g.worker.read().boost-19.2)<0.001);
    assert(Math.abs(g.worker.read().hp-321.8448)<0.001);
    a.speed=70;a.sample(a.car.data());engine(204,250);
    assert.equal(g.starts,1);assert.equal(g.stops,0);assert(g.worker.active());
    assert(Math.abs(g.worker.read().boost-20.4)<0.001);
    assert.equal(h.bg.getScreenSession(),s);
    console.log('PASS real background session remains live through screen switch and simulated P to D, 35 and 70 mph; photo album stops');
    h.providers[FES].available=false;
    assert.equal(g.worker.read().boost,null);assert.equal(g.worker.read().hp,null);
    h.providers[FES].available=true;
    h.power(false);assert(!c.enabled());assert.equal(g.stops,1);
    h.power(true);assert.equal(g.starts,1);assert(!c.enabled());
    a.speed=0;a.stage='P';h.visible(true);h.focus(true);
    await c.toggle(true);assert(c.enabled());h.panic(true);assert(!c.enabled());
    h.panic(false);assert.equal(g.starts,2);
    await c.toggle(true);assert(c.enabled());h.ctx.app.emit('shutdown');assert(!c.enabled());
    console.log('PASS missing provider yields dashes; head unit off, panic and shutdown stop widget; no automatic reactivation');
}
test().then(()=>process.exit(0)).catch(e=>{console.error(e);process.exit(1);});
